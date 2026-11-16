/**
 * Judges for find-or-create: given a proposed thing and the k best candidates
 * retrieved for it, decide "same as candidate X", "none of these" or "unsure",
 * with a probability.
 *
 * Embedding similarity shortlists; it does not decide (the apis.directory
 * calibration found same-pairs and different-pairs at the same median score).
 * A judge sees each side's context and decides.
 *
 * Every backend returns one {@link JudgeDecision} shape, which is
 * ai-database's `Judge` contract (structurally; this package sits below it).
 * Backends:
 *
 * - typed decision models, which answer a choice or a yes/no question with
 *   probabilities and no generated text ({@link createDecisionJudge} over a
 *   {@link DecisionTransport}): Jev (TypeSafe, `ai-providers/jev`), OpenAI's
 *   Decisions API (`ai-providers/openai-decisions`), Gemini's Decisions API
 *   and Cloudflare's Clef (`ai-providers/gemini`, `ai-providers/cloudflare-judge`)
 * - a generative judge with structured output (Gemini, `ai-providers/gemini`)
 * - a cross-encoder reranker as a non-LLM baseline (Cloudflare bge-reranker)
 *
 * Wrappers: {@link withJudgeBudget} (stop at a cost ceiling),
 * {@link withJudgeCache} (never pay twice for the same request),
 * {@link createCascadeJudge} (a cheap judge first, a stronger one only for
 * its uncertain band).
 *
 * @packageDocumentation
 */

// =============================================================================
// Contract
// =============================================================================

/** One side of a comparison: what the judge is told about a thing. */
export interface JudgeSubject {
  /** The thing's name as recorded (a vendor's term, or a vocabulary entry's name). */
  name: string
  /** What it means, in a sentence. */
  definition?: string
  /**
   * Further context, field name to text: for a proposal, the product, vendor,
   * verb and input it appeared with; for a candidate, example products,
   * typical verbs and known aliases. Empty values are dropped.
   */
  context?: Record<string, string | undefined>
}

/** A candidate the judge may pick, with where retrieval put it. */
export interface JudgeCandidate extends JudgeSubject {
  /** The candidate's id in the pool; the only ids a judge may return. */
  id: string
  /** 1 = best retrieved. */
  rank: number
  /** Retrieval similarity. */
  score: number
}

/**
 * Which question a judge answers. `same` (default): is the proposal the same
 * thing as one of the candidates? `choice`: a closed, deliberately coarse
 * list; which option covers the proposal, even when the proposal is narrower?
 * `noneLabel` says what "none" means there.
 */
export type JudgeQuestion =
  | { kind: 'same' }
  | { kind: 'choice'; instructions?: string; noneLabel?: string }

/** What a judge is asked. */
export interface JudgeRequest {
  /** The kind of thing (Noun, Verb, Vendor ...), used in the question. */
  noun: string
  proposal: JudgeSubject
  /** Best first (closed choice: the options, in the list's order). */
  candidates: readonly JudgeCandidate[]
  /** Default `{ kind: 'same' }`. */
  question?: JudgeQuestion
}

export type JudgeVerdict = 'same' | 'none' | 'unsure'

/**
 * Where the probability comes from: `calibrated` (the backend states its
 * probabilities are calibrated: decision models), `self-reported` (a
 * generative model's own number), `derived` (computed from a score, e.g. a
 * reranker's logit through a sigmoid). Whether any of them means what it says
 * is measured, not assumed.
 */
export type ProbabilitySource = 'calibrated' | 'self-reported' | 'derived'

export interface JudgeUsage {
  inputTokens: number
  outputTokens: number
  costUsd: number
}

/** A judge's answer. */
export interface JudgeDecision {
  verdict: JudgeVerdict
  /** Set when verdict is `same`: one of the request's candidate ids. */
  candidateId?: string
  /** The judge's probability that its verdict is right, in [0, 1]. */
  probability: number
  probabilitySource: ProbabilitySource
  /** Per option, when the backend gives them: candidate id (or {@link NONE_OPTION}) to probability. */
  probabilities?: Record<string, number>
  /** One sentence. Decision models give no text; theirs is generated from the probabilities. */
  reason: string
  /** The fields the judge relied on (or, for decision models, the fields it was shown). */
  fields: string[]
  /** Model id as called. */
  model: string
  usage: JudgeUsage
  latencyMs: number
  /** True when served from a cache (no call made). */
  cached?: boolean
}

/** A judge backend. */
export interface Judge {
  /** Stable identity: backend, model and mode (part of every cache key). */
  readonly id: string
  readonly model: string
  /** Version of the prompt/question wording; bump it when that changes. */
  readonly version: string
  /** Upper estimate of one call's cost, for budget checks before calling. */
  estimateUsd(request: JudgeRequest): number
  judge(request: JudgeRequest): Promise<JudgeDecision>
}

/** The option id meaning "none of the listed candidates". */
export const NONE_OPTION = 'none'

/** Version of the shared question wording below. */
export const JUDGE_QUESTION_VERSION = 'judge-q1'

// =============================================================================
// Shared wording and helpers
// =============================================================================

/** The fields of a subject, in a stable order, empty ones dropped. */
export function subjectFields(subject: JudgeSubject): Array<[string, string]> {
  const out: Array<[string, string]> = [['name', subject.name]]
  if (subject.definition?.trim()) out.push(['definition', subject.definition.trim()])
  for (const [k, v] of Object.entries(subject.context ?? {})) {
    if (typeof v === 'string' && v.trim()) out.push([k, v.trim()])
  }
  return out
}

/** A subject as a plain object (for a decision model's state). */
export function subjectObject(subject: JudgeSubject): Record<string, string> {
  return Object.fromEntries(subjectFields(subject))
}

/** Option ids shown to a judge: c1..ck in rank order (never the pool's own ids). */
export function optionIds(request: JudgeRequest): string[] {
  return request.candidates.map((_, i) => `c${i + 1}`)
}

/** The question every judge answers, worded once. */
export function sameQuestion(noun: string): string {
  const n = noun.toLowerCase()
  return (
    `Is the proposed ${n} the same thing as one of the listed existing ${n}s: ` +
    `the same real-world thing or concept, so that every use of the proposal could be ` +
    `recorded as that ${n} without losing or changing meaning? A broader, narrower or ` +
    `merely related ${n} is not the same.`
  )
}

/** The closed-choice question: the list is coarse on purpose, so narrower is not a reason for none. */
export function choiceQuestion(noun: string): string {
  const n = noun.toLowerCase()
  return (
    `Which ${n} on the closed list covers the proposal? The list is deliberately coarse: ` +
    `choose the ${n} whose definition covers the proposal even when the proposal is narrower or ` +
    `more specific; the specific meaning stays with the proposal. Answer ${NONE_OPTION} only when ` +
    `no ${n} on the list covers it without changing what it means.`
  )
}

/** Whether a request is a closed choice. */
export function isChoice(request: JudgeRequest): boolean {
  return request.question?.kind === 'choice'
}

/** The question a request asks, in words (its own instructions for a closed choice, when given). */
export function questionText(request: JudgeRequest): string {
  const q = request.question
  if (q?.kind === 'choice') return q.instructions?.trim() || choiceQuestion(request.noun)
  return sameQuestion(request.noun)
}

/** Every field name present in the request (proposal and candidates). */
export function fieldsShown(request: JudgeRequest): string[] {
  const names = new Set<string>()
  for (const [k] of subjectFields(request.proposal)) names.add(`proposal.${k}`)
  for (const c of request.candidates)
    for (const [k] of subjectFields(c)) names.add(`candidate.${k}`)
  return [...names]
}

/** Rough token count (chars / 4), for estimates only. */
export function approxTokens(text: string): number {
  return Math.ceil(text.length / 4)
}

/** Clamp to [0, 1]; NaN becomes 0. */
export function clampProbability(p: unknown): number {
  const n = typeof p === 'number' ? p : Number(p)
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0
}

/**
 * Enforce the contract on a backend's raw answer: a `same` must name one of
 * the request's candidates, else it becomes `unsure` (a judge cannot invent
 * an id).
 */
export function enforceCandidate(request: JudgeRequest, decision: JudgeDecision): JudgeDecision {
  if (decision.verdict !== 'same') {
    const { candidateId: _drop, ...rest } = decision
    return rest
  }
  if (decision.candidateId && request.candidates.some((c) => c.id === decision.candidateId)) {
    return decision
  }
  const { candidateId, ...rest } = decision
  return {
    ...rest,
    verdict: 'unsure',
    reason: `invalid candidate id ${JSON.stringify(candidateId ?? null)}: ${decision.reason}`,
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** An HTTP failure from a judge backend; never carries a key. */
export class JudgeHttpError extends Error {
  constructor(message: string, readonly status?: number, readonly retryable = false) {
    super(message)
    this.name = 'JudgeHttpError'
  }
}

/** Options for {@link postJson}. */
export interface PostJsonOptions {
  fetch?: typeof fetch
  /** Retries after the first attempt (default 3). */
  retries?: number
  retryDelayMs?: number
  /** Statuses worth retrying (default 429 and 5xx). */
  retryOn?: (status: number, body: string) => boolean
  /** Per-attempt timeout in ms (default 30000). */
  timeoutMs?: number
}

/**
 * POST JSON with retries (exponential backoff with jitter) and a per-attempt
 * timeout. Returns the parsed body and the elapsed time of the attempt that
 * succeeded and of all attempts.
 */
export async function postJson<T>(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  options: PostJsonOptions = {}
): Promise<{ json: T; latencyMs: number; totalMs: number; attempts: number }> {
  const doFetch = options.fetch ?? globalThis.fetch
  const retries = Math.max(0, options.retries ?? 3)
  const delay = options.retryDelayMs ?? 500
  const retryOn = options.retryOn ?? ((s: number) => s === 429 || s >= 500)
  const timeoutMs = options.timeoutMs ?? 30000
  const started = Date.now()
  for (let attempt = 0; ; attempt++) {
    const t0 = Date.now()
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined
    try {
      const res = await doFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
        ...(controller ? { signal: controller.signal } : {}),
      })
      if (!res.ok) {
        const text = (await res.text().catch(() => '')).slice(0, 400)
        throw new JudgeHttpError(
          `request to ${new URL(url).host} failed (${res.status}): ${text}`,
          res.status,
          retryOn(res.status, text)
        )
      }
      const json = (await res.json()) as T
      return {
        json,
        latencyMs: Date.now() - t0,
        totalMs: Date.now() - started,
        attempts: attempt + 1,
      }
    } catch (err) {
      const retryable =
        err instanceof JudgeHttpError ? err.retryable : err instanceof TypeError || isAbort(err)
      if (attempt >= retries || !retryable) throw err
      await sleep(delay * 2 ** attempt + Math.random() * delay * 0.5)
    } finally {
      if (timer) clearTimeout(timer)
    }
  }
}

function isAbort(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { name?: string }).name === 'AbortError'
}

/**
 * Run `fn` over `items` with at most `concurrency` in flight, keeping order.
 * One item's failure does not stop the others: each result is
 * `{ ok: true, value }` or `{ ok: false, error }`.
 */
export async function mapPool<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<Array<{ ok: true; value: R } | { ok: false; error: unknown }>> {
  const results: Array<{ ok: true; value: R } | { ok: false; error: unknown }> = new Array(
    items.length
  )
  let next = 0
  const worker = async () => {
    for (;;) {
      const i = next++
      if (i >= items.length) return
      try {
        results[i] = { ok: true, value: await fn(items[i]!, i) }
      } catch (error) {
        results[i] = { ok: false, error }
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, worker)
  )
  return results
}

// =============================================================================
// Typed decision models (Jev, OpenAI Decisions, Gemini Decisions, Clef)
// =============================================================================

/** A question to a decision model. */
export type DecisionQuestion =
  | { type: 'choice'; id: string; instructions: string; options: Record<string, string> }
  | { type: 'noul'; id: string; instructions: string }

/** A decision model's answer to one question. */
export type DecisionAnswer =
  | { type: 'choice'; choice: string; probabilities: Record<string, number>; confidence?: number }
  | { type: 'noul'; probability: number }
  | { type: 'refusal' }

export interface DecisionResponse {
  answers: Record<string, DecisionAnswer>
  usage: { inputTokens: number; outputTokens: number }
  /** Cost as billed, when the backend reports it (a gateway does). */
  costUsd?: number
  model: string
  latencyMs: number
}

/** One backend's wire format: state plus typed questions in, answers out. */
export interface DecisionTransport {
  /** Backend name, e.g. `jev`, `openai-decisions`, `gemini-decisions`, `clef`. */
  readonly backend: string
  readonly model: string
  /** List price per 1M input tokens (output is not charged by these models). */
  readonly usdPerMInput: number
  /** Most questions one request may carry. */
  readonly maxQuestions: number
  /** Most options one choice question may carry, when the backend states it. */
  readonly maxOptions?: number
  decide(state: Record<string, unknown>, questions: DecisionQuestion[]): Promise<DecisionResponse>
}

/** How a decision judge asks. */
export type DecisionMode = 'choice' | 'noul'

export interface DecisionJudgeOptions {
  transport: DecisionTransport
  /**
   * `choice`: one question, pick one of c1..ck or none (probabilities sum to 1).
   * `noul`: one yes/no question per candidate, P(same) each. Default `choice`.
   */
  mode?: DecisionMode
}

const NONE_DESCRIPTION = 'None of the listed candidates is the same thing as the proposal.'

/**
 * The state object a decision model reads: the task, the proposal, the
 * candidates (keyed c1..ck). A closed choice keys its options by their own
 * ids: the list is closed, so no id can be invented.
 */
export function decisionState(request: JudgeRequest): Record<string, unknown> {
  if (isChoice(request)) {
    return {
      task: questionText(request),
      proposal: subjectObject(request.proposal),
      options: Object.fromEntries(request.candidates.map((c) => [c.id, subjectObject(c)])),
    }
  }
  const ids = optionIds(request)
  return {
    task: sameQuestion(request.noun),
    proposal: subjectObject(request.proposal),
    candidates: Object.fromEntries(request.candidates.map((c, i) => [ids[i]!, subjectObject(c)])),
  }
}

function optionLabel(c: JudgeCandidate): string {
  const def = c.definition?.trim()
  const text = def ? `${c.name}: ${def}` : c.name
  return text.length > 300 ? `${text.slice(0, 297)}...` : text
}

/** An option of a closed choice: its definition (or name) and the wordings it covers. */
function choiceOptionLabel(c: JudgeCandidate): string {
  const covers = c.context?.['covers']?.trim()
  const text = `${c.definition?.trim() || c.name}${covers ? ` Also covers: ${covers}.` : ''}`
  return text.length > 300 ? `${text.slice(0, 297)}...` : text
}

const CHOICE_NONE_DESCRIPTION =
  'No option on the list covers the proposal without changing its meaning.'

/** Build the questions for a request in a mode (a closed choice is always one choice question). */
export function decisionQuestions(request: JudgeRequest, mode: DecisionMode): DecisionQuestion[] {
  if (isChoice(request)) {
    const options: Record<string, string> = {}
    for (const c of request.candidates) options[c.id] = choiceOptionLabel(c)
    const q = request.question as { noneLabel?: string }
    options[NONE_OPTION] = q.noneLabel?.trim() || CHOICE_NONE_DESCRIPTION
    return [
      {
        type: 'choice',
        id: 'match',
        instructions: `${questionText(
          request
        )} Pick the option (by its key in \`options\`) that covers \`proposal\`, or ${NONE_OPTION}.`,
        options,
      },
    ]
  }
  const ids = optionIds(request)
  const n = request.noun.toLowerCase()
  if (mode === 'choice') {
    const options: Record<string, string> = {}
    request.candidates.forEach((c, i) => (options[ids[i]!] = optionLabel(c)))
    options[NONE_OPTION] = NONE_DESCRIPTION
    return [
      {
        type: 'choice',
        id: 'match',
        instructions:
          `${sameQuestion(request.noun)} Pick the candidate (by its key in \`candidates\`) ` +
          `that is the same ${n} as \`proposal\`, or ${NONE_OPTION} if no candidate is.`,
        options,
      },
    ]
  }
  return request.candidates.map((c, i) => ({
    type: 'noul' as const,
    id: `same_${ids[i]}`,
    instructions:
      `Is \`proposal\` the same ${n} as \`candidates.${ids[i]}\` (${c.name}): the same ` +
      `real-world thing or concept, so that every use of the proposal could be recorded ` +
      `as it without losing or changing meaning? A broader, narrower or merely related ${n} is not the same.`,
  }))
}

function pct(p: number): string {
  return p.toFixed(2)
}

/** Read a decision response into a verdict (exported for tests and reuse). */
export function readDecision(
  request: JudgeRequest,
  mode: DecisionMode,
  response: DecisionResponse
): Pick<JudgeDecision, 'verdict' | 'candidateId' | 'probability' | 'probabilities' | 'reason'> {
  const ids = optionIds(request)
  const idOf = isChoice(request)
    ? (opt: string) => request.candidates.find((c) => c.id === opt)?.id
    : (opt: string) => request.candidates[ids.indexOf(opt)]?.id
  if (mode === 'choice' || isChoice(request)) {
    const a = response.answers['match']
    if (!a || a.type !== 'choice') {
      return {
        verdict: 'unsure',
        probability: 0,
        reason: `no choice answer (${a?.type ?? 'missing'})`,
      }
    }
    const probabilities: Record<string, number> = {}
    for (const [opt, p] of Object.entries(a.probabilities)) {
      const key = opt === NONE_OPTION ? NONE_OPTION : idOf(opt)
      if (key) probabilities[key] = clampProbability(p)
    }
    const top = Object.entries(a.probabilities).sort((x, y) => y[1] - x[1])
    const summary = top
      .slice(0, 3)
      .map(([o, p]) =>
        isChoice(request) || o === NONE_OPTION
          ? `${o} ${pct(p)}`
          : `${o}=${idOf(o) ?? '?'} ${pct(p)}`
      )
      .join(', ')
    const choice = a.choice
    const p = clampProbability(a.probabilities[choice] ?? a.confidence ?? 0)
    if (choice === NONE_OPTION) {
      return { verdict: 'none', probability: p, probabilities, reason: `choice: ${summary}` }
    }
    const candidateId = idOf(choice)
    if (!candidateId) {
      return {
        verdict: 'unsure',
        probability: 0,
        probabilities,
        reason: `unknown option ${choice}`,
      }
    }
    return {
      verdict: 'same',
      candidateId,
      probability: p,
      probabilities,
      reason: `choice: ${summary}`,
    }
  }

  const scored: Array<{ id: string; opt: string; p: number }> = []
  const probabilities: Record<string, number> = {}
  ids.forEach((opt, i) => {
    const a = response.answers[`same_${opt}`]
    if (a?.type === 'noul') {
      const p = clampProbability(a.probability)
      scored.push({ id: request.candidates[i]!.id, opt, p })
      probabilities[request.candidates[i]!.id] = p
    }
  })
  if (!scored.length) return { verdict: 'unsure', probability: 0, reason: 'no yes/no answers' }
  scored.sort((x, y) => y.p - x.p)
  const best = scored[0]!
  const second = scored[1]
  const summary = scored
    .slice(0, 3)
    .map((s) => `${s.opt}=${s.id} ${pct(s.p)}`)
    .join(', ')
  if (best.p >= 0.5 && second && second.p >= 0.5) {
    return {
      verdict: 'unsure',
      probability: 1 - second.p,
      probabilities,
      reason: `two candidates judged same: ${summary}`,
    }
  }
  if (best.p >= 0.5) {
    return {
      verdict: 'same',
      candidateId: best.id,
      probability: best.p,
      probabilities,
      reason: `P(same): ${summary}`,
    }
  }
  return {
    verdict: 'none',
    probability: 1 - best.p,
    probabilities,
    reason: `P(same) all below 0.5: ${summary}`,
  }
}

/**
 * A judge over a typed decision model: the proposal and candidates go in as
 * state; the answer is a choice (or per-candidate yes/no) with probabilities.
 * Option ids are c1..ck, mapped back to the pool's ids, so no id can be invented.
 */
export function createDecisionJudge(options: DecisionJudgeOptions): Judge {
  const { transport } = options
  const mode = options.mode ?? 'choice'
  const estimate = (request: JudgeRequest) => {
    const text =
      JSON.stringify(decisionState(request)) + JSON.stringify(decisionQuestions(request, mode))
    // Each yes/no question re-reads the state on some backends; count it per question.
    const reads = mode === 'noul' && !isChoice(request) ? Math.max(1, request.candidates.length) : 1
    return (approxTokens(text) * reads * 1.5 * transport.usdPerMInput) / 1e6
  }
  return {
    id: `${transport.backend}:${transport.model}:${mode}`,
    model: transport.model,
    version: `${JUDGE_QUESTION_VERSION}+${mode}`,
    estimateUsd: estimate,
    async judge(request: JudgeRequest): Promise<JudgeDecision> {
      if (!request.candidates.length) {
        return {
          verdict: 'none',
          probability: 1,
          probabilitySource: 'derived',
          reason: 'no candidates',
          fields: [],
          model: transport.model,
          usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
          latencyMs: 0,
        }
      }
      const questions = decisionQuestions(request, mode)
      const optionCount = request.candidates.length + 1
      const asChoice = mode === 'choice' || isChoice(request)
      if (asChoice && transport.maxOptions !== undefined && optionCount > transport.maxOptions) {
        throw new RangeError(
          `${transport.backend} takes at most ${transport.maxOptions} options per choice; ${optionCount} asked (with none)`
        )
      }
      if (questions.length > transport.maxQuestions) {
        throw new RangeError(
          `${transport.backend} takes at most ${transport.maxQuestions} questions; ${questions.length} asked (lower k)`
        )
      }
      const response = await transport.decide(decisionState(request), questions)
      const read = readDecision(request, asChoice ? 'choice' : mode, response)
      const costUsd =
        response.costUsd ?? (response.usage.inputTokens * transport.usdPerMInput) / 1e6
      return enforceCandidate(request, {
        ...read,
        probabilitySource: 'calibrated',
        fields: fieldsShown(request),
        model: response.model || transport.model,
        usage: { ...response.usage, costUsd },
        latencyMs: response.latencyMs,
      })
    },
  }
}

// =============================================================================
// Wrappers: budget, cache, cascade
// =============================================================================

/** Raised (and turned into an escalation by the gate) when a run's budget is spent. */
export class JudgeBudgetExceeded extends Error {
  constructor(readonly spentUsd: number, readonly maxUsd: number) {
    super(`judge budget spent: $${spentUsd.toFixed(4)} of $${maxUsd.toFixed(4)}`)
    this.name = 'JudgeBudgetExceeded'
  }
}

/**
 * A per-run spend counter shared by every judge wrapped with it.
 *
 * @deprecated Judges only. Use the shared spend ledger (`ai-providers/ledger`,
 * `withJudgeLedger`), which also counts embeddings and generateObject. Kept
 * because scripts outside the workspace still import it.
 */
export class JudgeBudget {
  spentUsd = 0
  calls = 0
  inputTokens = 0
  outputTokens = 0
  refused = 0
  constructor(readonly maxUsd: number) {}
  /** Would a call estimated at `usd` stay within the ceiling? */
  allows(usd: number): boolean {
    return this.spentUsd + usd <= this.maxUsd
  }
  record(usage: JudgeUsage): void {
    this.spentUsd += usage.costUsd
    this.inputTokens += usage.inputTokens
    this.outputTokens += usage.outputTokens
    this.calls++
  }
}

/**
 * Refuse (throw {@link JudgeBudgetExceeded}) any call whose estimate would
 * take the budget past its ceiling; record what each call actually cost.
 * Cached answers cost nothing and are never refused.
 *
 * @deprecated Use `withJudgeLedger` with a shared spend ledger.
 */
export function withJudgeBudget(judge: Judge, budget: JudgeBudget): Judge {
  return {
    ...judge,
    estimateUsd: (r) => judge.estimateUsd(r),
    async judge(request) {
      const estimate = judge.estimateUsd(request)
      if (!budget.allows(estimate)) {
        budget.refused++
        throw new JudgeBudgetExceeded(budget.spentUsd, budget.maxUsd)
      }
      const decision = await judge.judge(request)
      if (!decision.cached) budget.record(decision.usage)
      return decision
    },
  }
}

/** Where cached judge answers live (a JSONL file in scripts, a Map in tests). */
export interface JudgeCacheStore {
  get(key: string): Promise<JudgeDecision | undefined> | JudgeDecision | undefined
  set(key: string, decision: JudgeDecision): Promise<void> | void
}

/** A stable 106-bit hash as hex (two cyrb53 lanes); not cryptographic. */
export { stableHash } from './ledger.js'
import {
  stableHash,
  cachedCall,
  type ResponseCacheStore,
  type SpendLedger,
  type Upstream,
} from './ledger.js'

/** The cache key of a request to a judge: its id, version and the full request. */
export function judgeCacheKey(judge: Pick<Judge, 'id' | 'version'>, request: JudgeRequest): string {
  return stableHash(`${judge.id}\n${judge.version}\n${JSON.stringify(request)}`)
}

/** Serve repeated requests from `store`; store every new answer. */
export function withJudgeCache(judge: Judge, store: JudgeCacheStore): Judge {
  return withJudgeLedger(judge, { cache: store })
}

/** Options for {@link withJudgeLedger}. */
export interface JudgeLedgerOptions {
  /** The run's shared ledger: ceiling, replay mode, report. */
  ledger?: SpendLedger
  /** Where answers are cached (shared with the run's other judges if wanted). */
  cache?: ResponseCacheStore<JudgeDecision>
  /** Inputs every answer rests on beyond the request, recorded beside it. */
  upstream?: Upstream
}

/**
 * Put a judge on the run's shared ledger and cache: a cached answer is free
 * and never refused; in replay mode a miss is refused (`ReplayMiss`);
 * otherwise a call whose estimate would pass the ceiling is refused
 * (`SpendLedgerExceeded`) before it is made, and what each call cost is
 * recorded under kind `judge`. The cache key is {@link judgeCacheKey}.
 */
export function withJudgeLedger(judge: Judge, options: JudgeLedgerOptions): Judge {
  return {
    ...judge,
    estimateUsd: (r) => judge.estimateUsd(r),
    async judge(request) {
      const { value, cached } = await cachedCall<JudgeDecision>({
        ...(options.ledger ? { ledger: options.ledger } : {}),
        ...(options.cache ? { cache: options.cache } : {}),
        ...(options.upstream ? { upstream: options.upstream } : {}),
        kind: 'judge',
        model: judge.model,
        key: judgeCacheKey(judge, request),
        estimateUsd: judge.estimateUsd(request),
        label: `${request.noun}:${request.proposal.name}`,
        call: async () => {
          const decision = await judge.judge(request)
          // A wrapped judge that answered from its own cache cost nothing here.
          const usage = decision.cached
            ? { inputTokens: 0, outputTokens: 0, costUsd: 0 }
            : decision.usage
          return { value: decision, usage }
        },
      })
      return cached ? { ...value, cached: true } : value
    },
  }
}

/** A cheap estimate for the cache-aware budget check: 0 when the answer is cached. */
export function cacheAwareEstimate(
  judge: Judge,
  store: JudgeCacheStore
): (request: JudgeRequest) => Promise<number> {
  return async (request) =>
    (await store.get(judgeCacheKey(judge, request))) ? 0 : judge.estimateUsd(request)
}

export interface CascadeJudgeOptions {
  /** Below this probability the first judge's verdict goes to the second (default 0.8). */
  escalateBelow?: number
  /** Also send the first judge's `unsure` verdicts (default true). */
  escalateUnsure?: boolean
}

/**
 * A cheap judge first; only its uncertain band (probability below
 * `escalateBelow`, or unsure) is asked again of a stronger judge, whose
 * answer stands. Usage and latency are the sum of what was called.
 */
export function createCascadeJudge(
  first: Judge,
  second: Judge,
  options: CascadeJudgeOptions = {}
): Judge {
  const below = options.escalateBelow ?? 0.8
  const unsure = options.escalateUnsure ?? true
  return {
    id: `cascade(${first.id}<${below}>${second.id})`,
    model: `${first.model}>${second.model}`,
    version: `${first.version}|${second.version}`,
    estimateUsd: (r) => first.estimateUsd(r) + second.estimateUsd(r),
    async judge(request) {
      const a = await first.judge(request)
      const confident = a.probability >= below && !(unsure && a.verdict === 'unsure')
      if (confident) return { ...a, reason: `[${first.model}] ${a.reason}` }
      const b = await second.judge(request)
      return {
        ...b,
        reason: `[${second.model}; ${first.model} said ${a.verdict} p=${pct(a.probability)}] ${
          b.reason
        }`,
        usage: {
          inputTokens: a.usage.inputTokens + b.usage.inputTokens,
          outputTokens: a.usage.outputTokens + b.usage.outputTokens,
          costUsd: a.usage.costUsd + b.usage.costUsd,
        },
        latencyMs: a.latencyMs + b.latencyMs,
        cached: Boolean(a.cached && b.cached),
      }
    },
  }
}

/**
 * A judge for tests and offline demos: `decide` returns the verdict; usage is
 * zero. The contract (a `same` must name a shown candidate) is enforced.
 */
export function createStubJudge(
  decide: (request: JudgeRequest) => Partial<JudgeDecision> & Pick<JudgeDecision, 'verdict'>,
  options: { id?: string; costUsd?: number } = {}
): Judge & { calls: JudgeRequest[] } {
  const calls: JudgeRequest[] = []
  return {
    id: options.id ?? 'stub',
    model: 'stub',
    version: 'stub-1',
    calls,
    estimateUsd: () => options.costUsd ?? 0,
    async judge(request) {
      calls.push(request)
      const d = decide(request)
      return enforceCandidate(request, {
        probability: 1,
        probabilitySource: 'self-reported',
        reason: 'stub',
        fields: [],
        model: 'stub',
        latencyMs: 0,
        ...d,
        usage: d.usage ?? { inputTokens: 0, outputTokens: 0, costUsd: options.costUsd ?? 0 },
      })
    },
  }
}
