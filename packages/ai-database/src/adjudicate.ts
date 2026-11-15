/**
 * Adjudicated find-or-create: the judge step the gate lacked.
 *
 * Per proposed thing:
 *
 * 1. exact key (the id it would have) -> found
 * 2. normalised name, then known aliases (alsoRecordedAs, aliases) -> found
 * 3. retrieve the top k candidates by embedding
 * 4. a judge, shown the proposal with its context and the k candidates with
 *    theirs, returns same as candidate X | none of these | unsure, with a
 *    probability, a reason and the fields it relied on
 * 5. the committed gate core (`ai-functions/find-or-create` collect/decide)
 *    applies the guardrails: an id outside the k shown, a pick ranked below
 *    k, a pick scored below `sameFloor`, or a verdict below `minProbability`
 *    is unsure; unsure, a judge error, no judge, or a spent budget escalate;
 *    nothing is minted on uncertainty
 *
 * Every outcome (found, created, escalated) writes a {@link DecisionRecord}
 * through the provider (with the TSV store: `Decision.tsv`), carrying the
 * evidence: which tier hit, the candidates with ranks and scores, the
 * judge's verdict, probability, reason, fields, model, cost, and the step
 * version, so a reconcile pass and a person can audit it. A rerun reuses a
 * recorded decision: a found or created one outright, an escalated one when
 * the same candidates were retrieved, so the judge is not asked twice about
 * the same proposal and candidate set.
 *
 * Embedding similarity only shortlists here: with no calibrated band (the
 * default, `thresholds: null`), every non-exact case with candidates goes to
 * the judge.
 *
 * @packageDocumentation
 */

import { collect, decide, rankCandidates } from 'ai-functions/find-or-create'
import type { FindPorts, GateCandidate, Judgment, JudgePolicy, ThresholdBand, Verdict } from 'ai-functions/find-or-create'
import type { DBProvider } from './schema/provider.js'
import { hasSemanticSearch } from './schema/provider.js'
import { keySlug } from './natural-key.js'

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
  /** 1 = best retrieved. */
  rank: number
  score: number
}

export interface JudgeRequest {
  noun: string
  proposal: JudgeSubject
  candidates: readonly JudgeCandidate[]
}

/** A judge's answer (see ai-providers/judge for the backends). */
export interface JudgeDecision {
  verdict: 'same' | 'none' | 'unsure'
  candidateId?: string
  probability: number
  probabilitySource?: string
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
  /** Who proposed it (e.g. `product:stripe-payments`), recorded. */
  source?: string
  /** A closed pool never mints: create becomes escalate. */
  closedPool?: boolean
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
  /** The gate's mechanism (exact, judge, judge-none, judge-unsure, judge-budget, greenfield...). */
  mechanism: string
  /** A normalised-name or alias match that was handed to the judge (nameMatch: judge). */
  nameHit?: string
  /** Which evidence decided: key, name, alias, judge, similarity (auto-link band), none. */
  tier: 'key' | 'name' | 'alias' | 'judge' | 'similarity' | 'none'
  /** Top candidates as `id@score` in rank order, joined by "; ". */
  candidates: string
  /** Hash of the candidate ids shown, in order (decides reuse of an escalation). */
  candidateSet: string
  targetRank?: number
  targetScore?: number
  judgeVerdict?: string
  judgeCandidate?: string
  judgeProbability?: number
  judgeProbabilitySource?: string
  judgeReason?: string
  /** Fields the judge relied on, joined by ", ". */
  judgeFields?: string
  judgeModel?: string
  /** Judge id and version (`backend:model:mode@version`). */
  judgeVersion?: string
  judgeCostUsd?: number
  judgeLatencyMs?: number
  /** Gate confidence (judge probability, or similarity, or 1 for exact). */
  confidence: number
  reason?: string
  /** Version of this resolve step. */
  stepVersion: string
  /** `open` for an escalation awaiting a person or reconcile pass; else `decided`. */
  status: 'open' | 'decided'
  decidedAt: string
}

/** A decision plus what happened on this call (not stored). */
export interface ResolveResult extends DecisionRecord {
  /** A recorded decision was reused (no retrieval-to-judge round trip). */
  reused: boolean
  /** The judge was called (and paid for, unless its own cache answered). */
  judgeCalled: boolean
}

export const DECISION_TYPE = 'Decision'
export const ADJUDICATE_STEP_VERSION = 'resolve-1'

// =============================================================================
// Options
// =============================================================================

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
  /**
   * Retrieve the top k candidates for a proposal, best first. Default:
   * `provider.semanticSearch(noun, "name: definition", { limit: k })`.
   */
  retrieve?: (proposal: Proposal, k: number) => Promise<Array<{ id: string; score: number }>>
  /** How a pool record is shown to the judge. Default: name (or id), definition / description / meaning. */
  describe?: (record: Record<string, unknown>, noun: string) => JudgeSubject
  /** Known aliases of a pool record. Default: its `alsoRecordedAs` and `aliases` (array or comma list). */
  aliases?: (record: Record<string, unknown>) => string[]
  /** Persist a created thing; returns its id. Default: `provider.create(noun, proposal.id, data)`. */
  create?: (proposal: Proposal) => Promise<string>
  /**
   * What a normalised-name or alias match does. `link` (default): found, as
   * the design's find ladder says. `judge`: the match goes to the judge as
   * candidate 1 (score 1) with the retrieved ones, because a vendor's term can
   * be a homonym of a vocabulary name ("Zone", "Card", "Domain"). An exact key
   * always links.
   */
  nameMatch?: 'link' | 'judge'
  /** Record "created" without persisting (measurement runs). Default false. */
  dryRun?: boolean
  now?: () => string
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

/** What identifies a proposal: noun, name, id, definition and context. */
export function proposalFingerprint(p: Proposal): string {
  const ctx = Object.entries(p.context ?? {})
    .filter(([, v]) => typeof v === 'string' && v.trim())
    .sort(([a], [b]) => (a < b ? -1 : 1))
  return hash(JSON.stringify([p.noun, compactKey(p.name), p.id ?? '', p.definition ?? '', ctx]))
}

/** The decision record id for a proposal (stable across reruns). */
export function decisionId(p: Proposal): string {
  return `decision_${keySlug(p.noun)}_${keySlug(p.name).slice(0, 48) || 'blank'}_${proposalFingerprint(p).slice(0, 10)}`
}

function asList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String)
  if (typeof v === 'string') return v.split(/,\s*/)
  return []
}

function defaultAliases(record: Record<string, unknown>): string[] {
  return [...asList(record['alsoRecordedAs']), ...asList(record['aliases'])].map((s) => s.trim()).filter(Boolean)
}

function defaultDescribe(record: Record<string, unknown>): JudgeSubject {
  const name = String(record['name'] ?? record['title'] ?? record['$id'] ?? '')
  const def = record['definition'] ?? record['description'] ?? record['meaning']
  const subject: JudgeSubject = { name }
  if (typeof def === 'string' && def.trim()) subject.definition = def
  const aliases = defaultAliases(record)
  if (aliases.length) subject.context = { aliases: aliases.join(', ') }
  return subject
}

function judgmentFrom(decision: JudgeDecision): Judgment {
  const base = { probability: decision.probability, reason: decision.reason, fields: decision.fields }
  if (decision.verdict === 'same') {
    return { kind: 'same', candidateId: decision.candidateId ?? '', ...base }
  }
  return { kind: decision.verdict, ...base }
}

function judgmentFromRecord(r: DecisionRecord): Judgment | null {
  if (!r.judgeVerdict) return null
  if (r.judgeVerdict.startsWith('failed')) return null // a failure is retried, not reused
  const base = {
    probability: Number(r.judgeProbability ?? 0),
    reason: r.judgeReason ?? '',
    fields: (r.judgeFields ?? '').split(/,\s*/).filter(Boolean),
  }
  if (r.judgeVerdict === 'same') return { kind: 'same', candidateId: r.judgeCandidate ?? '', ...base }
  if (r.judgeVerdict === 'none' || r.judgeVerdict === 'unsure') return { kind: r.judgeVerdict, ...base }
  return null
}

// =============================================================================
// The adjudicator
// =============================================================================

export interface Adjudicator {
  resolve(proposal: Proposal): Promise<ResolveResult>
  /** Spend and counts for this run. */
  stats(): { judgeCalls: number; judgeCostUsd: number; budgetRefusals: number; reused: number }
}

/** Create an adjudicated find-or-create resolver over a provider. */
export function createAdjudicator(options: AdjudicatorOptions): Adjudicator {
  const { provider } = options
  const k = options.k ?? 10
  const policy: JudgePolicy = {
    k,
    sameFloor: options.sameFloor ?? 0,
    minProbability: options.minProbability ?? 0.5,
  }
  const stepVersion = options.stepVersion ?? ADJUDICATE_STEP_VERSION
  const decisionType = options.decisionType ?? DECISION_TYPE
  const maxUsd = options.maxUsd ?? Infinity
  const describe = options.describe ?? defaultDescribe
  const nameMatch = options.nameMatch ?? 'link'
  const aliasesOf = options.aliases ?? defaultAliases
  const now = options.now ?? (() => new Date().toISOString())
  const judgeVersion = options.judge ? `${options.judge.id}@${options.judge.version}` : undefined
  const stats = { judgeCalls: 0, judgeCostUsd: 0, budgetRefusals: 0, reused: 0 }

  async function retrieve(p: Proposal): Promise<Array<{ id: string; score: number }>> {
    if (options.retrieve) return options.retrieve(p, k)
    if (!hasSemanticSearch(provider)) return []
    const text = p.definition ? `${p.name}: ${p.definition}` : p.name
    const hits = await provider.semanticSearch(p.noun, text, { limit: k })
    return hits.map((h) => ({ id: h.$id, score: h.$score }))
  }

  async function exactTier(p: Proposal): Promise<{ id: string; tier: 'key' | 'name' | 'alias' } | null> {
    if (p.id && (await provider.get(p.noun, p.id).catch(() => null))) return { id: p.id, tier: 'key' }
    const key = compactKey(p.name)
    if (!key) return null
    const rows = await provider.list(p.noun)
    const byName = rows.find(
      (r) => compactKey(String(r['name'] ?? r['title'] ?? '')) === key || compactKey(String(r['$id'] ?? '')) === key
    )
    if (byName) return { id: String(byName['$id']), tier: 'name' }
    const byAlias = rows.find((r) => aliasesOf(r).some((a) => compactKey(a) === key))
    if (byAlias) return { id: String(byAlias['$id']), tier: 'alias' }
    return null
  }

  async function persist(id: string, record: DecisionRecord, existed: boolean): Promise<void> {
    const { $id: _id, $type: _t, ...data } = record
    if (existed) await provider.update(decisionType, id, data as Record<string, unknown>)
    else await provider.create(decisionType, id, data as Record<string, unknown>)
  }

  return {
    stats: () => ({ ...stats }),

    async resolve(proposal: Proposal): Promise<ResolveResult> {
      const id = decisionId(proposal)
      const existing = (await provider.get(decisionType, id).catch(() => null)) as DecisionRecord | null

      // A found or created decision stands while its target exists.
      if (existing && existing.outcome !== 'escalated' && existing.targetId && existing.stepVersion === stepVersion) {
        if (await provider.get(proposal.noun, existing.targetId).catch(() => null)) {
          stats.reused++
          return { ...existing, $id: id, reused: true, judgeCalled: false }
        }
      }

      const hit = await exactTier(proposal)
      // A name or alias hit is a candidate for the judge, not a link, when nameMatch is "judge".
      const nameHit = hit && hit.tier !== 'key' && nameMatch === 'judge' ? hit : null
      const exact = nameHit ? null : hit
      const retrievedHits = exact ? [] : await retrieve(proposal)
      const hits = nameHit
        ? [{ id: nameHit.id, score: 1 }, ...retrievedHits.filter((h) => h.id !== nameHit.id)]
        : retrievedHits
      const candidates: GateCandidate[] = exact
        ? [{ id: exact.id, score: 1, exact: true }]
        : hits.map((h) => ({ id: h.id, score: h.score, exact: false }))
      const ranked = rankCandidates(candidates).slice(0, k)
      const candidateSet = hash(ranked.map((c) => c.id).join('\n'))

      let judgeDecision: JudgeDecision | undefined
      let failedCause: string | undefined
      let judgeCalled = false
      let reusedJudgment = false

      const ports: FindPorts = {
        exact: async () => (exact ? { id: exact.id, score: 1, exact: true } : null),
        lexical: async () => [],
        vector: async () => ranked,
        thresholds: () => options.thresholds ?? null,
        judgePolicy: () => policy,
        judge: async (_input, shown): Promise<Judgment> => {
          // The same proposal and candidate set were judged before: reuse.
          if (existing && existing.candidateSet === candidateSet && existing.judgeVersion === judgeVersion) {
            const prior = judgmentFromRecord(existing)
            if (prior) {
              reusedJudgment = true
              return prior
            }
          }
          if (!options.judge) {
            failedCause = 'unavailable'
            return { kind: 'failed', cause: 'unavailable', reason: 'no judge configured' }
          }
          const request: JudgeRequest = {
            noun: proposal.noun,
            proposal: {
              name: proposal.name,
              ...(proposal.definition ? { definition: proposal.definition } : {}),
              ...(proposal.context ? { context: proposal.context } : {}),
            },
            candidates: await Promise.all(
              shown.map(async (c, i) => {
                const record = (await provider.get(proposal.noun, c.id).catch(() => null)) ?? { $id: c.id, name: c.id }
                return { ...describe(record, proposal.noun), id: c.id, rank: i + 1, score: c.score }
              })
            ),
          }
          const estimate = options.judge.estimateUsd?.(request) ?? 0
          if (stats.judgeCostUsd + estimate > maxUsd) {
            stats.budgetRefusals++
            failedCause = 'budget'
            return {
              kind: 'failed',
              cause: 'budget',
              reason: `budget: $${stats.judgeCostUsd.toFixed(4)} spent of $${maxUsd}`,
            }
          }
          try {
            judgeCalled = true
            judgeDecision = await options.judge.judge(request)
          } catch (err) {
            const name = err instanceof Error ? err.name : ''
            failedCause = name === 'JudgeBudgetExceeded' ? 'budget' : 'error'
            if (failedCause === 'budget') stats.budgetRefusals++
            return {
              kind: 'failed',
              cause: failedCause as 'budget' | 'error',
              reason: err instanceof Error ? err.message : String(err),
            }
          }
          stats.judgeCalls++
          if (!judgeDecision.cached) stats.judgeCostUsd += judgeDecision.usage?.costUsd ?? 0
          return judgmentFrom(judgeDecision)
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
        if (options.dryRun) {
          targetId = proposal.id
        } else if (options.create) {
          targetId = await options.create(proposal)
        } else {
          const data = proposal.data ?? {
            name: proposal.name,
            ...(proposal.definition ? { definition: proposal.definition } : {}),
          }
          const created = await provider.create(proposal.noun, proposal.id, data)
          targetId = String(created['$id'])
        }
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
        ...(nameHit ? { nameHit: `${nameHit.tier}:${nameHit.id}` } : {}),
        outcome,
        ...(targetId ? { targetId } : {}),
        mechanism: verdict.mechanism,
        tier,
        candidates: ranked.map((c) => `${c.id}@${c.score.toFixed(4)}`).join('; '),
        candidateSet,
        ...(targetIndex >= 0 ? { targetRank: targetIndex + 1, targetScore: ranked[targetIndex]!.score } : {}),
        confidence: verdict.confidence,
        ...(verdict.kind === 'quarantine' ? { reason: verdict.reason } : {}),
        stepVersion,
        status: outcome === 'escalated' ? 'open' : 'decided',
        decidedAt: now(),
      }
      if (judgment) {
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
        if (judgeDecision) {
          record.judgeModel = judgeDecision.model
          if (judgeDecision.probabilitySource) record.judgeProbabilitySource = judgeDecision.probabilitySource
          if (judgeDecision.usage) record.judgeCostUsd = judgeDecision.usage.costUsd
          if (judgeDecision.latencyMs !== undefined) record.judgeLatencyMs = judgeDecision.latencyMs
        } else if (reusedJudgment && existing) {
          for (const f of ['judgeModel', 'judgeProbabilitySource', 'judgeCostUsd', 'judgeLatencyMs'] as const) {
            if (existing[f] !== undefined) (record as unknown as Record<string, unknown>)[f] = existing[f]
          }
        }
      }
      void failedCause

      // An escalation already decided by a person (status changed) is left alone.
      if (existing && existing.outcome === 'escalated' && existing.status !== 'open') {
        stats.reused++
        return { ...existing, $id: id, reused: true, judgeCalled: false }
      }
      if (reusedJudgment) stats.reused++
      await persist(id, record, Boolean(existing))
      return { ...record, reused: reusedJudgment, judgeCalled }
    },
  }
}
