/**
 * Adjudicated find-or-create: the judge step the gate lacked.
 *
 * Per proposed thing (mode `match`, the default):
 *
 * 1. a review override for the proposal, when there is one, decides it
 * 2. exact key (the id it would have): found when the definitions agree
 *    (`keyMatch: 'compare'`, the default); otherwise the record goes to the
 *    judge as candidate 1
 * 3. normalised name (case and plural folded), then known aliases: found, or
 *    candidate 1 for the judge (`nameMatch: 'judge'`, per type)
 * 4. retrieve the top k candidates (default text: name, definition, context)
 * 5. a judge, shown the proposal and the k candidates with definitions,
 *    usage context and aliases, returns same as X | none | unsure with a
 *    probability (and, from decision models, every option's probability)
 * 6. the gate core (`ai-functions/find-or-create` collect/decide) applies the
 *    guardrails; unsure, a judge error, no judge, or a spent budget escalate;
 *    nothing is minted on uncertainty
 *
 * Mode `choice` (per type) is a closed choice: the judge chooses among every
 * option (given, or the type's whole pool), each shown with its definition
 * and the wordings it covers, and "none" escalates or creates as configured.
 * No retrieval. The options can also be the proposal's own
 * (`proposal.choice.options`), its k nearest pool records
 * (`options: 'retrieved'`), or a list of relations each offered in both
 * directions (`relations`; the decision records the relation and its
 * direction).
 *
 * `allow` limits what a proposal may meet, before the nearest k are taken.
 * `resolveMany` decides a list side by side against a closed pool;
 * {@link vectorRetriever} retrieves over vectors held outside the provider.
 *
 * Every outcome writes a {@link DecisionRecord} through the provider (with
 * the TSV store, `Decision.tsv`). Its id is the proposal's identity (type,
 * name, id, source), not its text, so a rerun finds it. A found or created
 * decision stands while the proposal's inputs (definition and context), the
 * step version and the judge are unchanged and its target exists (a created
 * target missing from a pool rebuilt in memory is replayed); an escalation is
 * re-judged when its candidate set changes. When a decision is recomputed the
 * record says why (`staleBecause`).
 *
 * @packageDocumentation
 */

import { collect, decide, rankCandidates } from 'ai-functions/find-or-create'
import type {
  FindPorts,
  GateCandidate,
  Judgment,
  JudgePolicy,
  ThresholdBand,
  Verdict,
} from 'ai-functions/find-or-create'
import type { DBProvider } from './schema/provider.js'
import { hasSemanticSearch } from './schema/provider.js'
import { keySlug } from './natural-key.js'
import { singularize } from './linguistic.js'
import { hasIndexedStore } from './store-indexes.js'

// =============================================================================
// The judge contract (ai-providers' judges satisfy it by shape)
// =============================================================================

/** What a judge is told about one side. */
export interface JudgeSubject {
  name: string
  definition?: string
  context?: Record<string, string | undefined>
}

/** A candidate the judge may pick. */
export interface JudgeCandidate extends JudgeSubject {
  id: string
  /** 1 = best retrieved (closed choice: the option's position). */
  rank: number
  score: number
}

/**
 * Which question the judge answers. `same` (default): is the proposal the
 * same thing as one of the candidates? `choice`: which option on a closed,
 * deliberately coarse list covers the proposal, even when the proposal is
 * narrower? `noneLabel` is what "none" means there.
 */
export type JudgeQuestion =
  | { kind: 'same' }
  | { kind: 'choice'; instructions?: string; noneLabel?: string }

export interface JudgeRequest {
  noun: string
  proposal: JudgeSubject
  candidates: readonly JudgeCandidate[]
  question?: JudgeQuestion
}

/** A judge's answer (see ai-providers/judge for the backends). */
export interface JudgeDecision {
  verdict: 'same' | 'none' | 'unsure'
  candidateId?: string
  probability: number
  probabilitySource?: string
  /** Per option (candidate id or `none`), when the backend gives them. */
  probabilities?: Record<string, number>
  reason: string
  fields: string[]
  model: string
  usage?: { inputTokens: number; outputTokens: number; costUsd: number }
  latencyMs?: number
  cached?: boolean
}

/** An injectable judge: Gemini, Jev, OpenAI or Gemini Decisions, Clef, a reranker, or a stub. */
export interface Judge {
  readonly id: string
  readonly model: string
  readonly version: string
  /** Upper estimate of one call's cost (for the budget check). Absent: 0. */
  estimateUsd?(request: JudgeRequest): number
  judge(request: JudgeRequest): Promise<JudgeDecision>
}

// =============================================================================
// Proposals and decision records
// =============================================================================

/** A proposed thing to find or create. */
export interface Proposal {
  /** The type to find it in or create it as. */
  noun: string
  /** Its name as proposed (a vendor's term, a mapper's proposal). */
  name: string
  /** The id it would have (a declared natural key), probed first. */
  id?: string
  definition?: string
  /** Where it was found: product, vendor, verb, input... shown to the judge. */
  context?: Record<string, string | undefined>
  /** What to persist on create (default `{ name, definition }`). */
  data?: Record<string, unknown>
  /** Who proposed it (e.g. `product:stripe-payments`): part of its identity, recorded. */
  source?: string
  /** A closed pool never mints: create becomes escalate. */
  closedPool?: boolean
  /**
   * This proposal's own closed choice: its options and, when they differ from
   * the type's, the question. A proposal that carries one is decided by
   * closed choice whatever the type's mode.
   */
  choice?: ProposalChoice
}

/** A closed choice asked about one proposal. */
export interface ProposalChoice {
  options: readonly ClosedChoiceOption[]
  instructions?: string
  noneLabel?: string
  /** What "none" does for this proposal (default: the type's setting). */
  none?: 'escalate' | 'create'
}

export type DecisionOutcome = 'found' | 'created' | 'escalated'

/** The audit row for one decision. Scalar fields only, so it reads as a TSV row. */
export interface DecisionRecord {
  $id: string
  $type?: string
  noun: string
  name: string
  source?: string
  outcome: DecisionOutcome
  /** The record found or created. */
  targetId?: string
  /** The gate's mechanism (exact, judge, judge-none, judge-unsure, choice, choice-none, override...). */
  mechanism: string
  /** A key, name or alias match that was handed to the judge as candidate 1. */
  nameHit?: string
  /** Which evidence decided. */
  tier: 'key' | 'name' | 'alias' | 'judge' | 'choice' | 'similarity' | 'review' | 'none'
  /** `match` (find-or-create) or `choice` (closed choice). */
  mode?: 'match' | 'choice'
  /** Top candidates as `id@score` in rank order, joined by "; ". */
  candidates: string
  /** Hash of the candidates shown, in order (decides reuse of an escalation). */
  candidateSet: string
  /** Hash of the proposal's identity: type, name, id, source. */
  proposalKey?: string
  /** Hash of the proposal's inputs: definition and context. */
  inputsHash?: string
  /**
   * What retrieved the candidates: `custom`, `semanticSearch`, `none`, or for
   * a closed choice `options` (the type's), `proposal` (its own), `relations`.
   */
  retrievedBy?: string
  /** Directed choice: the relation chosen, and whether it reads A to B (`forward`) or B to A. */
  relation?: string
  direction?: 'forward' | 'reverse'
  targetRank?: number
  targetScore?: number
  judgeVerdict?: string
  judgeCandidate?: string
  judgeProbability?: number
  judgeProbabilitySource?: string
  judgeReason?: string
  /** Fields the judge relied on (or was shown), joined by ", ". */
  judgeFields?: string
  judgeModel?: string
  /** Judge id and version (`backend:model:mode@version`). */
  judgeVersion?: string
  judgeCostUsd?: number
  judgeLatencyMs?: number
  /** Every option's probability, highest first: `id:0.86; none:0.06; ...`. */
  probabilities?: string
  /** The best option the judge did not choose, and its probability. */
  runnerUp?: string
  runnerUpProbability?: number
  /** Gate confidence (judge probability, or similarity, or 1 for exact and overrides). */
  confidence: number
  reason?: string
  /** Who decided: `gate`, or the override's author (`review:...`). */
  decidedBy?: string
  /** When a review override replaced a gate decision: what the gate had decided. */
  overriddenOutcome?: string
  overriddenTarget?: string
  overriddenProbability?: number
  /** Why this decision was recomputed instead of reused. */
  staleBecause?: string
  /** A later review's verdict on this decision (calibration; see gate-calibration.ts). */
  reviewOutcome?: 'agree' | 'disagree'
  reviewTarget?: string
  reviewedBy?: string
  reviewedAt?: string
  /** Version of this resolve step. */
  stepVersion: string
  /** `open` for an escalation awaiting a person or reconcile pass; else `decided`. */
  status: 'open' | 'decided'
  decidedAt: string
}

/** A decision plus what happened on this call (not stored). */
export interface ResolveResult extends DecisionRecord {
  /** A recorded decision was reused (no judge call). */
  reused: boolean
  /** The judge was called (and paid for, unless its own cache answered). */
  judgeCalled: boolean
  /** Bulk runs: the proposal could not be decided (the error's name); nothing was recorded. */
  error?: string
}

export const DECISION_TYPE = 'Decision'
export const ADJUDICATE_STEP_VERSION = 'resolve-2'

// =============================================================================
// Options
// =============================================================================

/** One option of a closed choice. */
export interface ClosedChoiceOption {
  id: string
  name?: string
  definition?: string
  /** Wordings the option covers (a narrower verb, a vendor term): shown to the judge. */
  covers?: string | readonly string[]
  /** A grouping shown with the option (e.g. read / write). */
  group?: string
  /** Anything else shown with the option (aliases, usage). */
  context?: Record<string, string | undefined>
  /** Its retrieval score, when the option was retrieved for this proposal. */
  score?: number
  /** Directed choice: the relation this option stands for, and which way it reads. */
  relation?: string
  direction?: 'forward' | 'reverse'
}

/** A relation offered in a directed choice. */
export interface DirectedRelation {
  id: string
  /** What the relation says of two things, in the judge's words: `means('A', 'B')`. */
  means: (from: string, to: string) => string
  /** A relation that reads the same both ways is offered once. */
  symmetric?: boolean
}

/**
 * The options of a directed choice: each relation twice, as `A_rel_B`
 * (forward) and `B_rel_A` (reverse), a symmetric one once. `a` and `b` are
 * the labels the proposal uses for its two things.
 */
export function directedOptions(
  relations: readonly DirectedRelation[],
  a = 'A',
  b = 'B'
): ClosedChoiceOption[] {
  return relations.flatMap((r) => {
    const forward: ClosedChoiceOption = {
      id: `${a}_${r.id}_${b}`,
      definition: r.means(a, b),
      relation: r.id,
      direction: 'forward',
    }
    if (r.symmetric) return [forward]
    return [
      forward,
      { id: `${b}_${r.id}_${a}`, definition: r.means(b, a), relation: r.id, direction: 'reverse' },
    ]
  })
}

export interface ClosedChoiceSettings {
  /**
   * The options: a list, a function of the proposal, or `'retrieved'` (the
   * proposal's k nearest pool records, a key or name match first). Default:
   * every record of the type in the provider (aliases as `covers`).
   */
  options?:
    | readonly ClosedChoiceOption[]
    | 'retrieved'
    | ((
        proposal: Proposal
      ) => readonly ClosedChoiceOption[] | Promise<readonly ClosedChoiceOption[]>)
  /** A directed choice: each relation is offered in both directions (see {@link directedOptions}). */
  relations?: readonly DirectedRelation[]
  /** What "none" does: `escalate` (default; a person decides) or `create`. */
  none?: 'escalate' | 'create'
  /** The question, in the judge's words (default: the backend's closed-choice wording). */
  instructions?: string
  /** What "none" means, shown as the none option. */
  noneLabel?: string
}

/** Gate settings for one type; each falls back to the adjudicator's. */
export interface NounGateSettings {
  /** `match` (find-or-create, default) or `choice` (closed choice). */
  mode?: 'match' | 'choice'
  choice?: ClosedChoiceSettings
  nameMatch?: 'link' | 'judge'
  keyMatch?: 'link' | 'compare' | 'judge'
  minProbability?: number
  sameFloor?: number
  k?: number
}

/** A review decision that outranks the gate for one proposal. */
export interface GateOverride {
  outcome: DecisionOutcome
  /** The record it is found as (outcome `found`). */
  targetId?: string
  /** Who decided (recorded as `decidedBy`). */
  decidedBy: string
  /** The rule applied (conventions.md R1...), recorded in the reason. */
  rule?: string
  reason?: string
}

/** Looks up the review decision for a proposal, if any. */
export type OverrideLookup = (
  proposal: Proposal
) => GateOverride | undefined | Promise<GateOverride | undefined>

export interface AdjudicatorOptions {
  provider: DBProvider
  /** Absent: every case that needs judging escalates (judge-unavailable). */
  judge?: Judge
  /** Candidates retrieved and shown (default 10). */
  k?: number
  /** A `same` on a candidate scored below this is unsure (default 0). */
  sameFloor?: number
  /** A `same` or `none` below this probability is unsure (default 0.5). */
  minProbability?: number
  /** Stop judging (escalate the rest) once this much has been spent this run. */
  maxUsd?: number
  /** Similarity band; default null (uncalibrated: the judge decides every non-exact case). */
  thresholds?: ThresholdBand | null
  /** Step version recorded on every decision (default {@link ADJUDICATE_STEP_VERSION}). */
  stepVersion?: string
  /** Provider type for decision records (default `Decision`). */
  decisionType?: string
  /** Per-type settings (mode, closed choice, name and key matching, floors). */
  nouns?: Record<string, NounGateSettings>
  /** Review decisions that outrank the judge (see {@link overridesFrom}). */
  overrides?: OverrideLookup
  /**
   * Retrieve the top k candidates for a proposal, best first. Default:
   * `provider.semanticSearch(noun, subjectText(proposal), { limit: k })`.
   */
  retrieve?: (
    proposal: Proposal,
    k: number,
    filter?: RetrieveFilter
  ) => Promise<Array<{ id: string; score: number }>>
  /**
   * Limit what a proposal may meet: a candidate (retrieved, matched by key or
   * name, or an option) for which this is false is never shown or found. It
   * is applied before the nearest k are taken.
   */
  allow?: (proposal: Proposal, candidateId: string) => boolean
  /** How a pool record is shown to the judge. Default {@link describeRecord}. */
  describe?: (record: Record<string, unknown>, noun: string) => JudgeSubject
  /** Known aliases of a pool record. Default: its `alsoRecordedAs` and `aliases` (array or comma list). */
  aliases?: (record: Record<string, unknown>) => string[]
  /** Persist a created thing; returns its id. Default: `provider.create(noun, proposal.id, data)`. */
  create?: (proposal: Proposal) => Promise<string>
  /**
   * A normalised-name or alias match: `link` (default), or `judge`: the match
   * goes to the judge as candidate 1 (score 1) with the retrieved ones,
   * because a vendor's term can be a homonym of a vocabulary name.
   */
  nameMatch?: 'link' | 'judge'
  /**
   * An exact key match: `compare` (default) links when the definitions agree
   * (or either is missing) and otherwise hands the record to the judge as
   * candidate 1; `judge` always hands it over; `link` always links.
   */
  keyMatch?: 'link' | 'compare' | 'judge'
  /** Whether two definitions describe one thing. Default: content-word overlap. */
  definitionsAgree?: (a: string, b: string) => boolean
  /** Record "created" without persisting (measurement runs). Default false. */
  dryRun?: boolean
  now?: () => string
}

/** What a retriever is told beyond the proposal and k. */
export interface RetrieveFilter {
  /** False for a candidate this proposal may not meet: leave it out before taking the top k. */
  allow: (candidateId: string) => boolean
}

// =============================================================================
// Helpers
// =============================================================================

/** Lowercase letters and digits only: "Email address", "EmailAddress", "email_address" agree. */
export function compactKey(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
}

/**
 * A name as the name tier compares it: case, punctuation and the plural of
 * the last word folded ("Payments", "payment", "PAYMENT" agree; "Email
 * addresses" and "EmailAddress" agree).
 */
export function nameKey(text: string): string {
  const words = text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
  if (words.length === 0) return ''
  const last = words[words.length - 1]!.toLowerCase()
  const single = last.length > 3 ? singularize(last) : last
  return compactKey([...words.slice(0, -1), single].join(' '))
}

function hash(text: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0')
}

function contextEntries(
  context: Record<string, string | undefined> | undefined
): Array<[string, string]> {
  return Object.entries(context ?? {})
    .filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].trim() !== '')
    .sort(([a], [b]) => (a < b ? -1 : 1))
}

/** A proposal's identity: type, normalised name, id and source. Stable while its text changes. */
export function proposalKey(p: Proposal): string {
  return hash(JSON.stringify([p.noun, compactKey(p.name), p.id ?? '', p.source ?? '']))
}

/** A proposal's inputs: definition and context. A change re-decides it. */
export function proposalInputsHash(p: Proposal): string {
  return hash(JSON.stringify([p.definition ?? '', contextEntries(p.context)]))
}

/** The decision record id for a proposal: its identity, not its text, so a rerun finds it. */
export function decisionId(p: Proposal): string {
  return `decision_${keySlug(p.noun)}_${keySlug(p.name).slice(0, 48) || 'blank'}_${proposalKey(
    p
  ).slice(0, 10)}`
}

/**
 * One line of text for a subject: name, definition, then every context field
 * (usage, aliases, ...). The default text for retrieval, because retrieval
 * was good only when the embedded text carried definition, context and aliases.
 */
export function subjectText(subject: JudgeSubject): string {
  const head = subject.definition?.trim()
    ? `${subject.name}: ${subject.definition.trim()}`
    : subject.name
  // Context keeps its given order here (as a reader wrote it), not sorted.
  const ordered = Object.entries(subject.context ?? {})
    .filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].trim() !== '')
    .map(([k, v]) => `${k}: ${v.trim()}`)
  return [head, ...ordered].join('. ')
}

function asList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String)
  if (typeof v === 'string') return v.split(/,\s*/)
  return []
}

function defaultAliases(record: Record<string, unknown>): string[] {
  return [...asList(record['alsoRecordedAs']), ...asList(record['aliases'])]
    .map((s) => s.trim())
    .filter(Boolean)
}

/** Record fields shown to a judge as usage context, when present. */
const USAGE_FIELDS = ['usedBy', 'usage', 'examples', 'context', 'products', 'notThis'] as const

/**
 * How a pool record is shown to a judge by default: name (or title, or id),
 * definition (or description, or meaning), aliases, usage context, and, for a
 * record that joined the pool from the queue, that it is not yet accepted.
 */
export function describeRecord(record: Record<string, unknown>): JudgeSubject {
  const name = String(record['name'] ?? record['title'] ?? record['$id'] ?? '')
  const def = record['definition'] ?? record['description'] ?? record['meaning']
  const subject: JudgeSubject = { name }
  if (typeof def === 'string' && def.trim()) subject.definition = def
  const context: Record<string, string> = {}
  const aliases = defaultAliases(record)
  if (aliases.length) context['aliases'] = aliases.join(', ')
  for (const f of USAGE_FIELDS) {
    const v = record[f]
    const text = Array.isArray(v) ? v.map(String).join(', ') : typeof v === 'string' ? v : ''
    if (text.trim()) context[f] = text.trim()
  }
  if (record['gateStatus'] === 'queued') {
    context['status'] = 'not yet accepted: itself waiting for a person'
  }
  if (Object.keys(context).length) subject.context = context
  return subject
}

const STOP = new Set(
  'the and for with from that this into onto over under its their which what when where who whom whose are was were has have had not but any all one two per via thing things record records'.split(
    ' '
  )
)

function contentWords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !STOP.has(w))
      .map((w) => (w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w))
  )
}

/** Default definition check: the two share at least a fifth of their content words. */
export function definitionsOverlap(a: string, b: string): boolean {
  const x = contentWords(a)
  const y = contentWords(b)
  if (x.size === 0 || y.size === 0) return true
  let shared = 0
  for (const w of x) if (y.has(w)) shared++
  return shared / new Set([...x, ...y]).size >= 0.2
}

function judgmentFrom(decision: JudgeDecision): Judgment {
  const base = {
    probability: decision.probability,
    reason: decision.reason,
    fields: decision.fields,
  }
  if (decision.verdict === 'same') {
    return { kind: 'same', candidateId: decision.candidateId ?? '', ...base }
  }
  return { kind: decision.verdict, ...base }
}

/** Probabilities highest first as `id:0.86; ...`, and the best option not chosen. */
function optionSpread(
  decision: JudgeDecision | undefined
): Pick<DecisionRecord, 'probabilities' | 'runnerUp' | 'runnerUpProbability'> {
  const entries = Object.entries(decision?.probabilities ?? {})
  if (!decision || entries.length === 0) return {}
  const sorted = [...entries].sort((a, b) => b[1] - a[1])
  const chosen =
    decision.verdict === 'same'
      ? decision.candidateId
      : decision.verdict === 'none'
      ? 'none'
      : undefined
  const runner = sorted.find(([id]) => id !== chosen)
  return {
    probabilities: sorted.map(([id, p]) => `${id}:${p.toFixed(2)}`).join('; '),
    ...(runner ? { runnerUp: runner[0], runnerUpProbability: runner[1] } : {}),
  }
}

/** A judge failure that means "stop spending": a run budget, the shared ledger, or replay mode. */
function budgetError(err: unknown): boolean {
  const name = err instanceof Error ? err.name : ''
  return name === 'JudgeBudgetExceeded' || name === 'SpendLedgerExceeded' || name === 'ReplayMiss'
}

// =============================================================================
// The adjudicator
// =============================================================================

/** Options for {@link Adjudicator.resolveMany}. */
export interface BulkResolveOptions {
  /** Decisions in flight at once (default 6). */
  concurrency?: number
  /** Called after each decision (progress, logging). */
  onDecision?: (result: ResolveResult, index: number, total: number) => void | Promise<void>
}

export interface BulkResolveResult {
  /** One result per proposal, in the order given. */
  results: ResolveResult[]
  /** Distinct proposals decided (or reused from the record). */
  decided: number
  /** Proposals with the identity of an earlier one in the list: they share its decision. */
  duplicates: number
  /** Proposals that could not be decided (their result carries `error`; nothing was recorded). */
  failed: number
}

export interface Adjudicator {
  /**
   * Decide one proposal. Two calls in flight for one proposal (the same
   * identity) share one decision.
   */
  resolve(proposal: Proposal): Promise<ResolveResult>
  /**
   * Decide a list side by side against a closed pool. The pool does not grow
   * during the call (every proposal is treated as `closedPool`), so order
   * does not matter; a proposal with the identity of an earlier one is
   * decided once, and one that throws does not stop the rest. For a pool
   * that grows as it is decided, use {@link runOrdered}.
   */
  resolveMany(
    proposals: readonly Proposal[],
    options?: BulkResolveOptions
  ): Promise<BulkResolveResult>
  /**
   * Add an escalated proposal to the pool as not yet accepted
   * (`gateStatus: 'queued'`), so later proposals meet it. No-op if present.
   */
  join(proposal: Proposal): Promise<void>
  /** The settings in force for a type (floors, mode, matching). */
  settings(
    noun: string
  ): Required<
    Pick<NounGateSettings, 'mode' | 'nameMatch' | 'keyMatch' | 'minProbability' | 'sameFloor' | 'k'>
  > & { choice?: ClosedChoiceSettings }
  /** Spend and counts for this run. */
  stats(): { judgeCalls: number; judgeCostUsd: number; budgetRefusals: number; reused: number }
}

interface NameIndex {
  byName: Map<string, string>
  byAlias: Map<string, string>
}

/** Create an adjudicated find-or-create resolver over a provider. */
export function createAdjudicator(options: AdjudicatorOptions): Adjudicator {
  const { provider } = options
  const stepVersion = options.stepVersion ?? ADJUDICATE_STEP_VERSION
  const decisionType = options.decisionType ?? DECISION_TYPE
  const maxUsd = options.maxUsd ?? Infinity
  const describe = options.describe ?? ((record: Record<string, unknown>) => describeRecord(record))
  const aliasesOf = options.aliases ?? defaultAliases
  const agree = options.definitionsAgree ?? definitionsOverlap
  const now = options.now ?? (() => new Date().toISOString())
  const judgeVersion = options.judge ? `${options.judge.id}@${options.judge.version}` : undefined
  const stats = { judgeCalls: 0, judgeCostUsd: 0, budgetRefusals: 0, reused: 0 }
  const names = new Map<string, Promise<NameIndex>>()
  const inFlight = new Map<string, Promise<ResolveResult>>()
  /** Estimates of judge calls now in flight, so calls side by side cannot pass the budget together. */
  let heldUsd = 0
  const allowed = (p: Proposal, id: string) => !options.allow || options.allow(p, id)

  function settings(noun: string) {
    const s = options.nouns?.[noun] ?? {}
    return {
      mode: s.mode ?? 'match',
      nameMatch: s.nameMatch ?? options.nameMatch ?? 'link',
      keyMatch: s.keyMatch ?? options.keyMatch ?? 'compare',
      minProbability: s.minProbability ?? options.minProbability ?? 0.5,
      sameFloor: s.sameFloor ?? options.sameFloor ?? 0,
      k: s.k ?? options.k ?? 10,
      ...(s.choice ? { choice: s.choice } : {}),
    } as ReturnType<Adjudicator['settings']>
  }

  /** Every record of a type, a page at a time (never truncated at a provider's default limit). */
  async function listAll(noun: string): Promise<Record<string, unknown>[]> {
    const out: Record<string, unknown>[] = []
    const page = 1000
    for (let offset = 0; ; offset += page) {
      const rows = await provider.list(noun, { limit: page, offset })
      out.push(...rows)
      if (rows.length < page) return out
    }
  }

  /** The type's names and aliases, read once per run and kept current as the run creates. */
  function nameIndex(noun: string): Promise<NameIndex> {
    let index = names.get(noun)
    if (!index) {
      index = listAll(noun).then((rows) => {
        const idx: NameIndex = { byName: new Map(), byAlias: new Map() }
        for (const r of rows) remember(idx, r)
        return idx
      })
      names.set(noun, index)
    }
    return index
  }

  function remember(idx: NameIndex, r: Record<string, unknown>): void {
    const id = String(r['$id'])
    for (const n of [String(r['name'] ?? r['title'] ?? ''), id]) {
      const key = nameKey(n)
      if (key && !idx.byName.has(key)) idx.byName.set(key, id)
    }
    for (const a of aliasesOf(r)) {
      const key = nameKey(a)
      if (key && !idx.byAlias.has(key)) idx.byAlias.set(key, id)
    }
  }

  async function noteCreated(
    noun: string,
    id: string,
    data: Record<string, unknown>
  ): Promise<void> {
    if (names.has(noun)) remember(await nameIndex(noun), { ...data, $id: id })
  }

  async function retrieve(
    p: Proposal,
    k: number
  ): Promise<{ hits: Array<{ id: string; score: number }>; by: string }> {
    const filter: RetrieveFilter = { allow: (id) => allowed(p, id) }
    if (options.retrieve) {
      const hits = await options.retrieve(p, k, filter)
      return { hits: options.allow ? hits.filter((h) => filter.allow(h.id)) : hits, by: 'custom' }
    }
    if (!hasSemanticSearch(provider)) return { hits: [], by: 'none' }
    const text = subjectText({
      name: p.name,
      ...(p.definition ? { definition: p.definition } : {}),
      ...(p.context ? { context: p.context } : {}),
    })
    // With a filter, ask for more until k allowed ones are in hand or the pool has no more.
    for (let limit = options.allow ? k * 4 : k; ; limit *= 4) {
      const raw = await provider.semanticSearch(p.noun, text, { limit })
      const hits = raw
        .map((h) => ({ id: h.$id, score: h.$score }))
        .filter((h) => filter.allow(h.id))
      if (!options.allow || hits.length >= k || raw.length < limit) {
        return { hits: hits.slice(0, k), by: 'semanticSearch' }
      }
    }
  }

  /** A key, name or alias match the proposal is allowed to meet. */
  async function exactHit(p: Proposal): ReturnType<typeof exactTier> {
    const hit = await exactTier(p)
    return hit && allowed(p, hit.id) ? hit : null
  }

  async function exactTier(p: Proposal): Promise<{
    id: string
    tier: 'key' | 'name' | 'alias'
    record: Record<string, unknown>
  } | null> {
    const byId = p.id ? await provider.get(p.noun, p.id).catch(() => null) : null
    if (byId && p.id) return { id: p.id, tier: 'key', record: byId }
    if (p.data && hasIndexedStore(provider)) {
      const byKey = await provider.findByKey(p.noun, p.data).catch(() => null)
      if (byKey) return { id: String(byKey['$id']), tier: 'key', record: byKey }
    }
    const key = nameKey(p.name)
    if (!key) return null
    const idx = await nameIndex(p.noun)
    const named = idx.byName.get(key)
    const aliased = named ? undefined : idx.byAlias.get(key)
    const id = named ?? aliased
    if (!id) return null
    const record = (await provider.get(p.noun, id).catch(() => null)) ?? { $id: id }
    return { id, tier: named ? 'name' : 'alias', record }
  }

  async function persist(id: string, record: DecisionRecord, existed: boolean): Promise<void> {
    const { $id: _id, $type: _t, ...data } = record
    if (existed) await provider.update(decisionType, id, data as Record<string, unknown>)
    else await provider.create(decisionType, id, data as Record<string, unknown>)
  }

  function dataOf(p: Proposal, extra?: Record<string, unknown>): Record<string, unknown> {
    return {
      ...(p.data ?? { name: p.name, ...(p.definition ? { definition: p.definition } : {}) }),
      ...extra,
    }
  }

  async function createTarget(p: Proposal): Promise<string | undefined> {
    if (options.dryRun) return p.id
    let id: string
    if (options.create) id = await options.create(p)
    else {
      const data = dataOf(p)
      const existing = p.id ? await provider.get(p.noun, p.id).catch(() => null) : null
      id = existing ? p.id! : String((await provider.create(p.noun, p.id, data))['$id'])
    }
    await noteCreated(p.noun, id, dataOf(p))
    return id
  }

  async function exists(noun: string, id: string | undefined): Promise<boolean> {
    return id ? Boolean(await provider.get(noun, id).catch(() => null)) : false
  }

  /** Why a recorded decision no longer stands for this proposal (empty: it stands). */
  function staleness(existing: DecisionRecord, inputs: string): string[] {
    const why: string[] = []
    if (existing.inputsHash !== inputs) why.push('inputs changed')
    if (existing.stepVersion !== stepVersion) why.push('step version changed')
    const judged =
      existing.tier === 'judge' || existing.tier === 'choice' || !!existing.judgeVerdict
    if (judged && judgeVersion && existing.judgeVersion !== judgeVersion) why.push('judge changed')
    if (existing.judgeVerdict?.startsWith('failed')) why.push('judge failed before')
    if (existing.mechanism === 'override') why.push('override withdrawn')
    return why
  }

  /** Ask the judge, with the budget, ledger and error handling every mode shares. */
  async function askJudge(request: JudgeRequest): Promise<{
    decision?: JudgeDecision
    failed?: { cause: 'budget' | 'error' | 'unavailable'; reason: string }
    called: boolean
  }> {
    if (!options.judge)
      return { failed: { cause: 'unavailable', reason: 'no judge configured' }, called: false }
    const estimate = options.judge.estimateUsd?.(request) ?? 0
    if (stats.judgeCostUsd + heldUsd + estimate > maxUsd) {
      stats.budgetRefusals++
      return {
        failed: {
          cause: 'budget',
          reason: `budget: $${stats.judgeCostUsd.toFixed(4)} spent of $${maxUsd}`,
        },
        called: false,
      }
    }
    heldUsd += estimate
    try {
      const decision = await options.judge.judge(request)
      stats.judgeCalls++
      if (!decision.cached) stats.judgeCostUsd += decision.usage?.costUsd ?? 0
      return { decision, called: true }
    } catch (err) {
      const budget = budgetError(err)
      if (budget) stats.budgetRefusals++
      return {
        failed: {
          cause: budget ? 'budget' : 'error',
          reason: err instanceof Error ? err.message : String(err),
        },
        called: true,
      }
    } finally {
      heldUsd -= estimate
    }
  }

  function judgeFieldsOnRecord(
    record: DecisionRecord,
    judgment: Judgment | undefined,
    decision?: JudgeDecision
  ): void {
    if (!judgment) return
    if (judgment.kind === 'failed') {
      record.judgeVerdict = `failed-${judgment.cause}`
      record.judgeReason = judgment.reason
    } else {
      record.judgeVerdict = judgment.kind
      if (judgment.kind === 'same') record.judgeCandidate = judgment.candidateId
      record.judgeProbability = judgment.probability
      record.judgeReason = judgment.reason
      record.judgeFields = judgment.fields.join(', ')
    }
    if (judgeVersion) record.judgeVersion = judgeVersion
    if (decision) {
      record.judgeModel = decision.model
      if (decision.probabilitySource) record.judgeProbabilitySource = decision.probabilitySource
      if (decision.usage) record.judgeCostUsd = decision.usage.costUsd
      if (decision.latencyMs !== undefined) record.judgeLatencyMs = decision.latencyMs
      Object.assign(record, optionSpread(decision))
    }
  }

  async function applyOverride(
    p: Proposal,
    o: GateOverride,
    id: string,
    existing: DecisionRecord | null,
    base: Pick<DecisionRecord, 'proposalKey' | 'inputsHash'>
  ): Promise<ResolveResult> {
    const reason = [o.rule, o.reason].filter(Boolean).join(': ')
    if (
      existing &&
      existing.mechanism === 'override' &&
      existing.inputsHash === base.inputsHash &&
      existing.outcome === o.outcome &&
      (existing.targetId ?? '') ===
        (o.outcome === 'found' ? o.targetId ?? '' : existing.targetId ?? '') &&
      existing.decidedBy === o.decidedBy
    ) {
      if (o.outcome === 'created' && !(await exists(p.noun, existing.targetId)))
        await createTarget(p)
      stats.reused++
      return { ...existing, $id: id, reused: true, judgeCalled: false }
    }
    let targetId: string | undefined
    if (o.outcome === 'found') targetId = o.targetId
    else if (o.outcome === 'created') targetId = await createTarget(p)
    const prior = existing && existing.mechanism !== 'override' ? existing : null
    const record: DecisionRecord = {
      $id: id,
      noun: p.noun,
      name: p.name,
      ...(p.source ? { source: p.source } : {}),
      outcome: o.outcome,
      ...(targetId ? { targetId } : {}),
      mechanism: 'override',
      tier: 'review',
      mode: p.choice ? 'choice' : settings(p.noun).mode,
      candidates: '',
      candidateSet: '',
      ...base,
      confidence: 1,
      ...(reason ? { reason } : {}),
      decidedBy: o.decidedBy,
      ...(prior
        ? {
            overriddenOutcome: prior.outcome,
            ...(prior.targetId ? { overriddenTarget: prior.targetId } : {}),
            ...(prior.judgeProbability !== undefined
              ? { overriddenProbability: Number(prior.judgeProbability) }
              : {}),
          }
        : existing
        ? {
            ...(existing.overriddenOutcome
              ? { overriddenOutcome: existing.overriddenOutcome }
              : {}),
            ...(existing.overriddenTarget ? { overriddenTarget: existing.overriddenTarget } : {}),
            ...(existing.overriddenProbability !== undefined
              ? { overriddenProbability: existing.overriddenProbability }
              : {}),
          }
        : {}),
      stepVersion,
      status: o.outcome === 'escalated' ? 'open' : 'decided',
      decidedAt: now(),
    }
    await persist(id, record, Boolean(existing))
    return { ...record, reused: false, judgeCalled: false }
  }

  interface ChoicePlan {
    options: ClosedChoiceOption[]
    /** Recorded as `retrievedBy`. */
    by: string
    /** The options carry retrieval scores. */
    scored: boolean
  }

  /**
   * Options that are a given list (the proposal's own, the type's list or
   * function, or relations), not pool records. Undefined: the options come
   * from the pool.
   */
  async function listedOptions(
    p: Proposal,
    c: ClosedChoiceSettings | undefined
  ): Promise<ChoicePlan | undefined> {
    const plan = (options: readonly ClosedChoiceOption[], by: string): ChoicePlan => ({
      options: options.filter((o) => allowed(p, o.id)),
      by,
      scored: options.some((o) => o.score !== undefined),
    })
    if (p.choice) return plan(p.choice.options, 'proposal')
    if (c?.relations) return plan(directedOptions(c.relations), 'relations')
    if (typeof c?.options === 'function') return plan(await c.options(p), 'options')
    if (Array.isArray(c?.options))
      return plan(c.options as readonly ClosedChoiceOption[], 'options')
    return undefined
  }

  /** Options from the pool: the proposal's nearest k (`'retrieved'`), or every record of the type. */
  async function poolOptions(
    p: Proposal,
    s: ReturnType<Adjudicator['settings']>
  ): Promise<ChoicePlan> {
    const optionOf = (r: Record<string, unknown>): ClosedChoiceOption => {
      const subject = describe(r, p.noun)
      return {
        id: String(r['$id']),
        name: subject.name,
        ...(subject.definition ? { definition: subject.definition } : {}),
      }
    }
    if (s.choice?.options === 'retrieved') {
      const hit = await exactHit(p)
      const retrieved = await retrieve(p, s.k)
      const hits = (
        hit
          ? [{ id: hit.id, score: 1 }, ...retrieved.hits.filter((h) => h.id !== hit.id)]
          : retrieved.hits
      ).slice(0, s.k)
      const options = await Promise.all(
        hits.map(async (h) => {
          const record = (await provider.get(p.noun, h.id).catch(() => null)) ?? {
            $id: h.id,
            name: h.id,
          }
          const context = describe(record, p.noun).context
          return {
            ...optionOf({ ...record, $id: h.id }),
            ...(context ? { context } : {}),
            score: Number(h.score.toFixed(4)),
          }
        })
      )
      return { options, by: retrieved.by, scored: true }
    }
    const rows = (await listAll(p.noun)).filter((r) => allowed(p, String(r['$id'])))
    return {
      options: rows.map((r) => {
        const aliases = describe(r, p.noun).context?.['aliases']
        return { ...optionOf(r), ...(aliases ? { covers: aliases } : {}) }
      }),
      by: 'options',
      scored: false,
    }
  }

  async function resolveChoice(
    p: Proposal,
    id: string,
    existing: DecisionRecord | null,
    base: Pick<DecisionRecord, 'proposalKey' | 'inputsHash'>,
    stale: string[],
    listed: ChoicePlan | undefined
  ): Promise<ResolveResult> {
    const s = settings(p.noun)
    const plan = listed ?? (await poolOptions(p, s))
    const opts = plan.options
    const candidates: JudgeCandidate[] = opts.map((o, i) => {
      const covers = typeof o.covers === 'string' ? o.covers : (o.covers ?? []).join(', ')
      const context: Record<string, string> = {}
      for (const [k, v] of Object.entries(o.context ?? {})) {
        if (typeof v === 'string' && v.trim() !== '') context[k] = v
      }
      if (covers) context['covers'] = covers
      if (o.group) context['group'] = o.group
      return {
        id: o.id,
        name: o.name ?? o.id,
        ...(o.definition ? { definition: o.definition } : {}),
        ...(Object.keys(context).length ? { context } : {}),
        rank: i + 1,
        score: o.score ?? 0,
      }
    })
    const candidateSet = hash(
      JSON.stringify(candidates.map((c) => [c.id, c.definition ?? '', c.context ?? {}]))
    )

    // An escalation over the same options is not asked again.
    if (
      existing &&
      existing.outcome === 'escalated' &&
      stale.length === 0 &&
      existing.candidateSet === candidateSet
    ) {
      stats.reused++
      return { ...existing, $id: id, reused: true, judgeCalled: false }
    }

    const instructions = p.choice?.instructions ?? s.choice?.instructions
    const noneLabel = p.choice?.noneLabel ?? s.choice?.noneLabel
    const question: JudgeQuestion = {
      kind: 'choice',
      ...(instructions ? { instructions } : {}),
      ...(noneLabel ? { noneLabel } : {}),
    }
    const request: JudgeRequest = {
      noun: p.noun,
      proposal: {
        name: p.name,
        ...(p.definition ? { definition: p.definition } : {}),
        ...(p.context ? { context: p.context } : {}),
      },
      candidates,
      question,
    }
    // Nothing to choose among (every option filtered out, or nothing retrieved): the judge is not asked.
    const asked: Awaited<ReturnType<typeof askJudge>> = candidates.length
      ? await askJudge(request)
      : { called: false }
    const d = asked.decision
    let outcome: DecisionOutcome = 'escalated'
    let mechanism: string
    let targetId: string | undefined
    let judgment: Judgment | undefined
    if (!candidates.length) {
      mechanism = 'choice-no-options'
    } else if (!d) {
      mechanism = `judge-${asked.failed!.cause}`
      judgment = { kind: 'failed', cause: asked.failed!.cause, reason: asked.failed!.reason }
    } else {
      judgment = judgmentFrom(d)
      const sure = d.probability >= s.minProbability
      if (d.verdict === 'same' && d.candidateId && candidates.some((c) => c.id === d.candidateId)) {
        if (sure) {
          outcome = 'found'
          targetId = d.candidateId
          mechanism = 'choice'
        } else mechanism = 'choice-low'
      } else if (d.verdict === 'same') {
        mechanism = 'choice-unknown-option'
      } else if (d.verdict === 'none' && sure) {
        if ((p.choice?.none ?? s.choice?.none ?? 'escalate') === 'create' && !p.closedPool) {
          outcome = 'created'
          targetId = await createTarget(p)
          mechanism = 'choice-none-create'
        } else mechanism = 'choice-none'
      } else mechanism = 'choice-unsure'
    }
    const targetIndex = targetId ? candidates.findIndex((c) => c.id === targetId) : -1
    const chosen = targetIndex >= 0 ? opts[targetIndex] : undefined
    const record: DecisionRecord = {
      $id: id,
      noun: p.noun,
      name: p.name,
      ...(p.source ? { source: p.source } : {}),
      outcome,
      ...(targetId ? { targetId } : {}),
      mechanism,
      tier: 'choice',
      mode: 'choice',
      candidates: candidates
        .map((c) => (plan.scored ? `${c.id}@${c.score.toFixed(4)}` : c.id))
        .join('; '),
      candidateSet,
      ...base,
      retrievedBy: plan.by,
      ...(chosen?.relation ? { relation: chosen.relation } : {}),
      ...(chosen?.direction ? { direction: chosen.direction } : {}),
      ...(targetIndex >= 0
        ? {
            targetRank: targetIndex + 1,
            ...(plan.scored ? { targetScore: candidates[targetIndex]!.score } : {}),
          }
        : {}),
      confidence: d?.probability ?? 0,
      decidedBy: 'gate',
      ...(stale.length && existing ? { staleBecause: stale.join(', ') } : {}),
      stepVersion,
      status: outcome === 'escalated' ? 'open' : 'decided',
      decidedAt: now(),
    }
    judgeFieldsOnRecord(record, judgment, d)
    await persist(id, record, Boolean(existing))
    return { ...record, reused: false, judgeCalled: asked.called }
  }

  const api: Adjudicator = {
    stats: () => ({ ...stats }),
    settings,

    async join(proposal: Proposal): Promise<void> {
      if (proposal.id && (await exists(proposal.noun, proposal.id))) return
      if (options.create) {
        const id = await options.create({
          ...proposal,
          data: dataOf(proposal, { gateStatus: 'queued' }),
        })
        await noteCreated(proposal.noun, id, dataOf(proposal))
        return
      }
      const created = await provider.create(
        proposal.noun,
        proposal.id,
        dataOf(proposal, { gateStatus: 'queued' })
      )
      await noteCreated(proposal.noun, String(created['$id']), dataOf(proposal))
    },

    async resolve(proposal: Proposal): Promise<ResolveResult> {
      const id = decisionId(proposal)
      const running = inFlight.get(id)
      if (running) {
        const shared = await running
        stats.reused++
        return { ...shared, reused: true, judgeCalled: false }
      }
      const run = resolveOne(proposal, id).finally(() => inFlight.delete(id))
      inFlight.set(id, run)
      return run
    },

    async resolveMany(proposals, bulk = {}): Promise<BulkResolveResult> {
      const results = new Array<ResolveResult>(proposals.length)
      const firstOf = new Map<string, number>()
      const todo: number[] = []
      const copies: Array<[number, number]> = []
      proposals.forEach((p, i) => {
        const id = decisionId(p)
        const first = firstOf.get(id)
        if (first === undefined) {
          firstOf.set(id, i)
          todo.push(i)
        } else copies.push([i, first])
      })
      let next = 0
      let done = 0
      let failed = 0
      const worker = async () => {
        while (next < todo.length) {
          const i = todo[next++]!
          const p: Proposal = { ...proposals[i]!, closedPool: true }
          try {
            results[i] = await api.resolve(p)
          } catch (err) {
            failed++
            results[i] = notDecided(p, err)
          }
          await bulk.onDecision?.(results[i]!, done++, todo.length)
        }
      }
      const width = Math.max(1, Math.min(bulk.concurrency ?? 6, todo.length))
      await Promise.all(Array.from({ length: width }, worker))
      for (const [i, first] of copies) {
        results[i] = { ...results[first]!, reused: true, judgeCalled: false }
      }
      return { results, decided: todo.length - failed, duplicates: copies.length, failed }
    },
  }
  return api

  /** What a bulk run returns for a proposal that threw: open, not recorded, to be run again. */
  function notDecided(p: Proposal, err: unknown): ResolveResult {
    return {
      $id: decisionId(p),
      noun: p.noun,
      name: p.name,
      ...(p.source ? { source: p.source } : {}),
      outcome: 'escalated',
      mechanism: 'not-decided',
      tier: 'none',
      candidates: '',
      candidateSet: '',
      proposalKey: proposalKey(p),
      inputsHash: proposalInputsHash(p),
      confidence: 0,
      reason: err instanceof Error ? err.message : String(err),
      stepVersion,
      status: 'open',
      decidedAt: now(),
      reused: false,
      judgeCalled: false,
      error: err instanceof Error ? err.name : 'Error',
    }
  }

  async function resolveOne(proposal: Proposal, id: string): Promise<ResolveResult> {
    const existing = (await provider
      .get(decisionType, id)
      .catch(() => null)) as DecisionRecord | null
    const base = { proposalKey: proposalKey(proposal), inputsHash: proposalInputsHash(proposal) }
    const s = settings(proposal.noun)

    // 1. A review decision outranks everything.
    const override = options.overrides ? await options.overrides(proposal) : undefined
    if (override) return applyOverride(proposal, override, id, existing, base)

    // An escalation a person has decided (status changed by hand) is left alone.
    if (existing && existing.outcome === 'escalated' && existing.status !== 'open') {
      stats.reused++
      return { ...existing, $id: id, reused: true, judgeCalled: false }
    }

    const stale = existing ? staleness(existing, base.inputsHash) : []
    const choiceMode = s.mode === 'choice' || !!proposal.choice
    const listed = choiceMode ? await listedOptions(proposal, s.choice) : undefined
    // A choice among listed options is found while its target is still on the list.
    const stands = (target: string) =>
      listed
        ? Promise.resolve(listed.options.some((o) => o.id === target))
        : exists(proposal.noun, target)

    // 2. A found or created decision stands while nothing it rests on changed.
    if (existing && stale.length === 0 && existing.outcome !== 'escalated' && existing.targetId) {
      if (existing.outcome === 'created') {
        if (!(await exists(proposal.noun, existing.targetId))) await createTarget(proposal)
        stats.reused++
        return { ...existing, $id: id, reused: true, judgeCalled: false }
      }
      if (await stands(existing.targetId)) {
        stats.reused++
        return { ...existing, $id: id, reused: true, judgeCalled: false }
      }
      stale.push('target missing')
    }

    if (choiceMode) return resolveChoice(proposal, id, existing, base, stale, listed)

    // 3. Key, name and alias.
    const hit = await exactHit(proposal)
    let toJudge: typeof hit = null
    let exact: typeof hit = null
    if (hit?.tier === 'key') {
      const theirs = describe(hit.record, proposal.noun).definition
      const disagree =
        s.keyMatch === 'judge' ||
        (s.keyMatch === 'compare' &&
          !!proposal.definition &&
          !!theirs &&
          !agree(proposal.definition, theirs))
      if (disagree) toJudge = hit
      else exact = hit
    } else if (hit) {
      if (s.nameMatch === 'judge') toJudge = hit
      else exact = hit
    }

    // 4. Retrieval.
    const retrieved = exact ? { hits: [], by: 'none' } : await retrieve(proposal, s.k)
    const hits = toJudge
      ? [{ id: toJudge.id, score: 1 }, ...retrieved.hits.filter((h) => h.id !== toJudge!.id)]
      : retrieved.hits
    const candidates: GateCandidate[] = exact
      ? [{ id: exact.id, score: 1, exact: true }]
      : hits.map((h) => ({ id: h.id, score: h.score, exact: false }))
    const ranked = rankCandidates(candidates).slice(0, s.k)
    const candidateSet = hash(ranked.map((c) => c.id).join('\n'))

    // An escalation with the same candidates, nothing else changed, is not judged again.
    if (
      existing &&
      existing.outcome === 'escalated' &&
      stale.length === 0 &&
      existing.candidateSet === candidateSet
    ) {
      stats.reused++
      return { ...existing, $id: id, reused: true, judgeCalled: false }
    }
    if (existing && existing.candidateSet !== candidateSet && existing.outcome === 'escalated') {
      stale.push('candidates changed')
    }

    // 5. The judge, through the gate core's guardrails.
    let judgeDecision: JudgeDecision | undefined
    let judgeCalled = false
    const policy: JudgePolicy = {
      k: s.k,
      sameFloor: s.sameFloor,
      minProbability: s.minProbability,
    }
    const ports: FindPorts = {
      exact: async () => (exact ? { id: exact.id, score: 1, exact: true } : null),
      lexical: async () => [],
      vector: async () => ranked,
      thresholds: () => options.thresholds ?? null,
      judgePolicy: () => policy,
      judge: async (_input, shown): Promise<Judgment> => {
        const request: JudgeRequest = {
          noun: proposal.noun,
          proposal: {
            name: proposal.name,
            ...(proposal.definition ? { definition: proposal.definition } : {}),
            ...(proposal.context ? { context: proposal.context } : {}),
          },
          candidates: await Promise.all(
            shown.map(async (c, i) => {
              const record = (await provider.get(proposal.noun, c.id).catch(() => null)) ?? {
                $id: c.id,
                name: c.id,
              }
              return { ...describe(record, proposal.noun), id: c.id, rank: i + 1, score: c.score }
            })
          ),
        }
        const asked = await askJudge(request)
        judgeCalled = asked.called
        if (!asked.decision) {
          const f = asked.failed!
          return { kind: 'failed', cause: f.cause, reason: f.reason }
        }
        judgeDecision = asked.decision
        return judgmentFrom(asked.decision)
      },
    }

    const evidence = await collect(
      {
        text: proposal.name,
        noun: proposal.noun,
        mode: 'asymmetric-match',
        ...(proposal.closedPool ? { closedPool: true } : {}),
      },
      ports
    )
    const verdict: Verdict = decide(evidence)

    let outcome: DecisionOutcome
    let targetId: string | undefined
    if (verdict.kind === 'link') {
      outcome = 'found'
      targetId = verdict.canonical
    } else if (verdict.kind === 'mint') {
      outcome = 'created'
      targetId = await createTarget(proposal)
    } else {
      outcome = 'escalated'
    }

    const judgment = evidence.judgment
    const targetIndex = targetId ? ranked.findIndex((c) => c.id === targetId) : -1
    const tier: DecisionRecord['tier'] = exact
      ? exact.tier
      : verdict.mechanism === 'auto-link'
      ? 'similarity'
      : judgment
      ? 'judge'
      : 'none'
    const record: DecisionRecord = {
      $id: id,
      noun: proposal.noun,
      name: proposal.name,
      ...(proposal.source ? { source: proposal.source } : {}),
      ...(toJudge ? { nameHit: `${toJudge.tier}:${toJudge.id}` } : {}),
      outcome,
      ...(targetId ? { targetId } : {}),
      mechanism: verdict.mechanism,
      tier,
      mode: 'match',
      candidates: ranked.map((c) => `${c.id}@${c.score.toFixed(4)}`).join('; '),
      candidateSet,
      ...base,
      retrievedBy: exact ? 'none' : retrieved.by,
      ...(targetIndex >= 0
        ? { targetRank: targetIndex + 1, targetScore: ranked[targetIndex]!.score }
        : {}),
      confidence: verdict.confidence,
      ...(verdict.kind === 'quarantine' ? { reason: verdict.reason } : {}),
      decidedBy: 'gate',
      ...(stale.length && existing ? { staleBecause: stale.join(', ') } : {}),
      stepVersion,
      status: outcome === 'escalated' ? 'open' : 'decided',
      decidedAt: now(),
    }
    judgeFieldsOnRecord(record, judgment ?? undefined, judgeDecision)
    await persist(id, record, Boolean(existing))
    return { ...record, reused: false, judgeCalled }
  }
}

// =============================================================================
// Ordered runs against a growing pool
// =============================================================================

export interface OrderedRunOptions {
  /**
   * The run's order: proposals sort by this key ascending (e.g. `-uses` for
   * most-used first), then by type, normalised name and id, so the order does
   * not depend on how the input was built. Default: by name.
   */
  order?: (proposal: Proposal) => number | string
  /**
   * Which decided proposals join the pool the next ones meet: `created`
   * (default; a created proposal is in the pool by being created) or
   * `created+escalated` (an escalated one joins too, marked not yet accepted).
   */
  joinPool?: 'created' | 'created+escalated'
  /** Called after each decision (progress, logging). */
  onDecision?: (result: ResolveResult, index: number, total: number) => void | Promise<void>
}

export interface OrderedRunResult {
  /** One result per proposal, in run order. */
  results: ResolveResult[]
  /** Proposal id (or decision id) to the record it was found as, chains followed. */
  redirects: Map<string, string>
}

/**
 * Decide a list of proposals one at a time, in a stable order, each against
 * the pool as the earlier decisions left it. Resumable: a rerun reuses every
 * decision whose inputs are unchanged (created targets are replayed into a
 * pool rebuilt in memory), so a killed run picks up where it stopped and
 * pays only for what it had not decided.
 */
export async function runOrdered(
  adjudicator: Adjudicator,
  proposals: readonly Proposal[],
  options: OrderedRunOptions = {}
): Promise<OrderedRunResult> {
  const keyOf = options.order ?? ((p: Proposal) => nameKey(p.name))
  const sorted = proposals
    .map((p) => ({ p, k: keyOf(p) }))
    .sort((a, b) => {
      if (a.k !== b.k) return a.k < b.k ? -1 : 1
      const x = [a.p.noun, nameKey(a.p.name), a.p.id ?? '', a.p.source ?? ''].join('\u0000')
      const y = [b.p.noun, nameKey(b.p.name), b.p.id ?? '', b.p.source ?? ''].join('\u0000')
      return x < y ? -1 : x > y ? 1 : 0
    })
    .map((e) => e.p)
  const results: ResolveResult[] = []
  const redirects = new Map<string, string>()
  for (const [i, p] of sorted.entries()) {
    const r = await adjudicator.resolve(p)
    results.push(r)
    const self = p.id ?? r.$id
    if (r.outcome === 'found' && r.targetId && r.targetId !== p.id) {
      redirects.set(self, redirects.get(r.targetId) ?? r.targetId)
    } else if (r.outcome === 'escalated' && options.joinPool === 'created+escalated') {
      await adjudicator.join(p)
    }
    await options.onDecision?.(r, i, sorted.length)
  }
  return { results, redirects }
}

// =============================================================================
// Review overrides
// =============================================================================

/** One curated decision row (the reconcile's `curated/noun-decisions.tsv` shape). */
export interface OverrideRow {
  noun: string
  /** Matched by normalised name, or by source when given. */
  name?: string
  source?: string
  /**
   * `sameAs` / `notANoun` (found as target), `new` / `narrowerThan` (accepted:
   * created), `ownerDecision` (stays queued), or an explicit outcome.
   */
  decision: string
  target?: string
  by?: string
  rule?: string
  reason?: string
}

/**
 * Review overrides from curated rows: the lookup an adjudicator takes as
 * `overrides`. Unknown decisions are ignored (the gate decides).
 */
export function overridesFrom(rows: readonly OverrideRow[]): OverrideLookup {
  const byName = new Map<string, GateOverride>()
  const bySource = new Map<string, GateOverride>()
  for (const row of rows) {
    const decidedBy = row.by ?? 'review'
    const common = {
      decidedBy,
      ...(row.rule ? { rule: row.rule } : {}),
      ...(row.reason ? { reason: row.reason } : {}),
    }
    let o: GateOverride | undefined
    switch (row.decision) {
      case 'sameAs':
      case 'notANoun':
      case 'found':
        if (row.target) o = { outcome: 'found', targetId: row.target, ...common }
        break
      case 'new':
      case 'created':
        o = { outcome: 'created', ...common }
        break
      case 'narrowerThan':
        o = {
          outcome: 'created',
          ...common,
          reason: [row.reason, row.target ? `narrower than ${row.target}` : '']
            .filter(Boolean)
            .join('; '),
        }
        break
      case 'ownerDecision':
      case 'escalated':
        o = { outcome: 'escalated', ...common }
        break
    }
    if (!o) continue
    if (row.source) bySource.set(`${row.noun}\u0000${row.source}`, o)
    if (row.name) byName.set(`${row.noun}\u0000${nameKey(row.name)}`, o)
  }
  return (p) =>
    (p.source ? bySource.get(`${p.noun}\u0000${p.source}`) : undefined) ??
    byName.get(`${p.noun}\u0000${nameKey(p.name)}`)
}

// =============================================================================
// Retrieval over vectors held outside the provider
// =============================================================================

export interface VectorRetrieverOptions {
  /**
   * The pool: one vector per candidate id (an embedding cache read once, not
   * the provider's own vectors). Ties keep this order.
   */
  pool: Iterable<readonly [string, ArrayLike<number>]>
  /** The proposal's vector. Undefined: nothing is retrieved for it. */
  query: (
    proposal: Proposal
  ) => ArrayLike<number> | undefined | Promise<ArrayLike<number> | undefined>
  /** Candidates shown first whatever their score (a mapper's own "nearest"), at score 1. */
  force?: (proposal: Proposal) => readonly string[]
}

function unitVector(v: ArrayLike<number>): Float32Array {
  let s = 0
  for (let i = 0; i < v.length; i++) s += v[i]! * v[i]!
  s = Math.sqrt(s) || 1
  return Float32Array.from(v as ArrayLike<number>, (x) => x / s)
}

/**
 * A `retrieve` for {@link AdjudicatorOptions} over vectors held outside the
 * provider: cosine top k, with the adjudicator's `allow` filter applied
 * before the top k are taken. The pool is normalised once.
 */
export function vectorRetriever(
  options: VectorRetrieverOptions
): NonNullable<AdjudicatorOptions['retrieve']> {
  let pool: Array<{ id: string; vector: Float32Array }> | undefined
  return async (proposal, k, filter) => {
    pool ??= [...options.pool].map(([id, v]) => ({ id, vector: unitVector(v) }))
    const allow = filter?.allow ?? (() => true)
    const forced = (options.force?.(proposal) ?? []).filter((id) => allow(id))
    const raw = await options.query(proposal)
    if (!raw) return forced.map((id) => ({ id, score: 1 })).slice(0, k)
    const q = unitVector(raw)
    const scored: Array<{ id: string; score: number }> = []
    for (const { id, vector } of pool) {
      if (!allow(id) || forced.includes(id)) continue
      let score = 0
      for (let j = 0; j < q.length; j++) score += q[j]! * vector[j]!
      scored.push({ id, score })
    }
    scored.sort((a, b) => b.score - a.score)
    return [...forced.map((id) => ({ id, score: 1 })), ...scored].slice(0, k)
  }
}
