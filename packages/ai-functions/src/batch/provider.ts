/**
 * BatchProvider Port
 *
 * Defines the explicit port (interface) that every batch provider adapter must
 * satisfy, plus helpers that concentrate logic genuinely shared across adapters
 * (polling, concurrent processing, in-memory job tracking, JSON-Schema conversion).
 *
 * Each provider file (`anthropic.ts`, `openai.ts`, `google.ts`, `bedrock.ts`,
 * `cloudflare.ts`, `memory.ts`) is now a small adapter that satisfies this port
 * and concentrates on provider-specific HTTP/SDK calls and request/response shapes.
 *
 * Port + 4 adapters = real seam. The port lives here so provider files don't
 * import shared logic from each other and can't accidentally diverge.
 *
 * @packageDocumentation
 */

import { zodSchema } from 'ai'
import { changesAddress, checkModelName, isOfSameGateway } from 'language-models/addresses'
import type { ZodTypeAny } from 'zod'
import { blockedError } from '../blocked-answer.js'
import { NO_ANSWER } from '../batch-queue.js'
import { sentInput } from '../cache-tokens.js'
import { schema as convertSchema } from '../schema.js'
import type {
  BatchAdapter,
  BatchItem,
  BatchJob,
  BatchQueueOptions,
  BatchResult,
  BatchStatus,
} from '../batch-queue.js'
import { thrownMessage } from '@org.ai/types'
import { CONTEXT_FULL, cutOffMessage } from '../output-limit.js'

// Re-export the port and its types so adapters can import everything from
// `./provider.js` rather than reaching into `../batch-queue.js`.
export type {
  BatchAdapter,
  BatchItem,
  BatchJob,
  BatchQueueOptions,
  BatchResult,
  BatchSubmitResult,
  BatchProvider,
  BatchStatus,
  FlexAdapter,
} from '../batch-queue.js'

export { DEFAULT_BATCH_MODELS, registerBatchAdapter, registerFlexAdapter } from '../batch-queue.js'

// ============================================================================
// Polling helper (shared by all adapters that have async batch jobs)
// ============================================================================

/** Terminal states for a batch job — polling stops here. */
const TERMINAL_STATUSES: ReadonlySet<BatchStatus> = new Set([
  'completed',
  'failed',
  'cancelled',
  'expired',
])

/** Statuses that should trigger result fetch. */
const RESULT_STATUSES: ReadonlySet<BatchStatus> = new Set(['completed', 'cancelled', 'failed'])

/**
 * Default `waitForCompletion` implementation built on top of `getStatus` +
 * `getResults`. Adapters with non-standard completion semantics can still
 * override `waitForCompletion`, but most don't need to.
 *
 * @param adapter   The batch adapter to poll
 * @param batchId   The batch id to poll
 * @param options.pollInterval  Poll interval in ms (default: 5000)
 * @param options.fetchResultsOn  Statuses for which results should be fetched.
 *                                Defaults to `completed`, `cancelled`, `failed`.
 * @param options.throwOn  Statuses that should throw rather than fetch results.
 */
export async function pollUntilComplete(
  adapter: Pick<BatchAdapter, 'getStatus' | 'getResults'>,
  batchId: string,
  options: {
    pollInterval?: number
    fetchResultsOn?: ReadonlySet<BatchStatus>
    throwOn?: ReadonlySet<BatchStatus>
  } = {}
): Promise<BatchResult[]> {
  const pollInterval = options.pollInterval ?? 5000
  const fetchResultsOn = options.fetchResultsOn ?? RESULT_STATUSES
  const throwOn = options.throwOn

  while (true) {
    const status = await adapter.getStatus(batchId)

    if (throwOn?.has(status.status)) {
      throw new Error(`Batch ${status.status}`)
    }

    if (fetchResultsOn.has(status.status) || TERMINAL_STATUSES.has(status.status)) {
      return adapter.getResults(batchId)
    }

    await sleep(pollInterval)
  }
}

// ============================================================================
// Concurrent processing helper (shared by flex adapters and "local" providers)
// ============================================================================

/**
 * Run `processItem` over `items` with bounded concurrency, optionally
 * sleeping between waves to respect provider rate limits. Per-item failures
 * are caught and emitted as `{ status: 'failed', error }` results so a single
 * bad item never poisons the whole batch.
 *
 * Used by flex adapters (OpenAI, Google, Bedrock) and by the "local" providers
 * (Google, Bedrock, Cloudflare) that fake batch processing with concurrent
 * direct API calls.
 */
export async function processConcurrently(
  items: BatchItem[],
  processItem: (item: BatchItem) => Promise<BatchResult>,
  options: {
    concurrency?: number
    delayBetweenWaves?: number
    onWaveComplete?: (results: BatchResult[]) => void
  } = {}
): Promise<BatchResult[]> {
  const concurrency = options.concurrency ?? 10
  const delay = options.delayBetweenWaves ?? 0
  const results: BatchResult[] = []

  for (let i = 0; i < items.length; i += concurrency) {
    const wave = items.slice(i, i + concurrency)

    const waveResults = await Promise.all(
      wave.map(async (item) => {
        try {
          return await processItem(item)
        } catch (error) {
          return failedResult(item, error)
        }
      })
    )

    results.push(...waveResults)
    options.onWaveComplete?.(results)

    if (delay > 0 && i + concurrency < items.length) {
      await sleep(delay)
    }
  }

  return results
}

/**
 * The usage of a result, with 0 for a number that the provider left out. Without any number there is no usage,
 * and then a budget counts an estimate.
 */
export function usageOf(
  prompt: number | null | undefined,
  completion: number | null | undefined
): Pick<BatchResult, 'usage'> {
  if (typeof prompt !== 'number' && typeof completion !== 'number') return {}
  const promptTokens = prompt ?? 0
  const completionTokens = completion ?? 0
  return {
    usage: { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens },
  }
}

/** The usage from what a provider sent, with the whole prompt and the tokens of its cache if there are any */
export function usageWithCache(
  sent: object | null | undefined,
  completion: number | null | undefined
): Pick<BatchResult, 'usage'> {
  const { inputTokens, ...cache } = sentInput(sent)
  const { usage } = usageOf(inputTokens, completion)
  return usage ? { usage: { ...usage, ...cache } } : {}
}

/** Build a `failed` BatchResult from an unknown thrown value. */
export function failedResult(item: BatchItem, error: unknown): BatchResult {
  return {
    id: item.id,
    customId: item.id,
    status: 'failed',
    error: thrownMessage(error, 'The request'),
  }
}

/** Where a provider says that the answer has its normal end */
const NORMAL_END =
  /^(stop|end_turn|stop_sequence|finish|finished|stop_criteria_met|complete|completed)$/i

/** A part of an answer. Thinking has another `type`, the mark `thought`, or no `text`. */
export interface AnswerPart {
  type?: string
  text?: string
  thought?: boolean
}

/** The text in all parts of an answer, without the thinking. Undefined if no part has a text. */
export function joinedText(
  content: string | AnswerPart[] | null | undefined
): string | null | undefined {
  if (!Array.isArray(content)) return content
  const texts = content
    .filter(({ type = 'text', thought }) => type === 'text' && !thought)
    .flatMap(({ text }) => text ?? [])
  return texts.length > 0 ? texts.join('') : undefined
}

/**
 * The text of an answer. Models can answer with nothing, for example when there is no problem to report:
 * then the answer has its place in the response (`isThere`) and a normal end, but no text.
 */
export function textOf(
  text: string | null | undefined,
  isThere: boolean,
  stopReason: string | null | undefined
): string | undefined {
  return text ?? (isThere && NORMAL_END.test(stopReason ?? '') ? '' : undefined)
}

/**
 * A result that the provider stopped at the limit of output tokens is not complete: it fails, but
 * keeps what there is. Providers call this `length`, `max_tokens`, `MAX_TOKENS` or `LENGTH`. Claude
 * also stops when its context window is full.
 *
 * A result without an answer fails too: the model refused, a filter blocked the answer, or the response has a form that the adapter
 * does not know. An empty text with a normal end is an answer, unless there is a schema.
 */
export function checkAnswer(
  result: BatchResult,
  stopReason: string | null | undefined,
  options: {
    maxTokens?: number | undefined
    hasSchema?: boolean
    refusal?: string | null
    /** A guardrail masked values in the text, such as names, and blocked nothing, so this is an answer */
    isOnlyMasked?: boolean | undefined
  } = {}
): BatchResult {
  const { maxTokens, hasSchema, refusal, isOnlyMasked } = options
  const isFull = stopReason === CONTEXT_FULL
  if (!isFull && !/^(length|max_tokens)$/i.test(stopReason ?? '')) {
    const why = stopReason ? ` (it stopped with '${stopReason}')` : ''
    const failed = (error: string): BatchResult => ({ ...result, status: 'failed', error })
    const text = typeof result.result === 'string' ? result.result : undefined
    const blocked = blockedError(
      [stopReason],
      { refusal: refusal || undefined, isOnlyMasked: isOnlyMasked && !!result.result },
      { text }
    )
    if (blocked) return { ...failed(blocked.message), cause: blocked }
    // Without any reason, an empty text stays an answer
    const isBadlyEmpty =
      result.result === '' && (hasSchema || (!!stopReason && !NORMAL_END.test(stopReason)))
    if (result.result !== undefined && !isBadlyEmpty) return result
    return failed(`${NO_ANSWER}${why}`)
  }
  const cutOff = isFull ? CONTEXT_FULL : 'length'
  return { ...result, status: 'failed', error: cutOffMessage(maxTokens, cutOff), cutOff }
}

/** Gives back the ID of a batch, or throws if it is not one part of the address of a request */
export function checkBatchId(id: string): string {
  if (typeof id !== 'string' || id.includes('/') || changesAddress(id)) {
    const shown = typeof id === 'string' ? JSON.stringify(id) : `A value of the type ${typeof id}`
    throw new Error(`${shown} is not the ID of a batch, so no request was sent.`)
  }
  return id
}

/**
 * The model of a batch, for a provider with the name in the address. Throws if the name could change
 * this address.
 */
export const modelOf = (options: { model?: string | undefined }, fallback: string): string =>
  checkModelName(options.model || fallback)

/**
 * The gateway of a batch: that of the settings, or else of the environment. Undefined without an
 * address or a token. The token of the environment goes to no other owner than that of AI_GATEWAY_URL.
 */
export function gatewayOf(settings: {
  gatewayUrl: string | undefined
  gatewayToken: string | undefined
}): { gatewayUrl: string; gatewayToken: string } | undefined {
  const envUrl = process.env['AI_GATEWAY_URL']
  const gatewayUrl = settings.gatewayUrl || envUrl
  const gatewayToken = settings.gatewayToken || process.env['AI_GATEWAY_TOKEN']
  if (!gatewayUrl || !gatewayToken) return undefined
  if (!settings.gatewayToken && envUrl && !isOfSameGateway(gatewayUrl, envUrl)) {
    // An address that is not complete is not even of its own gateway
    if (!isOfSameGateway(envUrl, envUrl)) {
      throw new Error(
        'AI_GATEWAY_URL must be the complete address of a gateway that starts with https://, so no request was sent. At Cloudflare it has the account and the name of the gateway.'
      )
    }
    throw new Error(
      'AI_GATEWAY_TOKEN is for the gateway of AI_GATEWAY_URL, and `gatewayUrl` is another one, so no request was sent. Set `gatewayToken` too.'
    )
  }
  return { gatewayUrl, gatewayToken }
}

/** Throws for a gateway token of only blanks, which ai-providers refuses too */
export function checkGatewayToken(token: string | undefined): void {
  if (token && !token.trim()) {
    throw new Error(
      'The gateway token has only blanks, so no request was sent. Set `gatewayToken` or AI_GATEWAY_TOKEN.'
    )
  }
}

// ============================================================================
// LocalJobStore — in-memory job tracking shared by google/bedrock/cloudflare
// ============================================================================

/**
 * Internal job state for adapters that don't have a real provider-side batch
 * API and need to track jobs locally (Google, Bedrock, Cloudflare).
 */
export interface LocalJobState {
  items: BatchItem[]
  options: BatchQueueOptions
  results: BatchResult[]
  status: BatchStatus
  createdAt: Date
  completedAt?: Date
  /** Optional adapter-specific metadata (e.g. Bedrock's jobArn) */
  meta?: Record<string, unknown>
}

/**
 * Per-provider in-memory job registry. Encapsulates the
 * `Map<jobId, state>` + counter + status/result lookup pattern that
 * google/bedrock/cloudflare were each duplicating.
 */
export class LocalJobStore {
  private readonly jobs = new Map<string, LocalJobState>()
  private counter = 0

  constructor(private readonly idPrefix: string) {}

  create(items: BatchItem[], options: BatchQueueOptions): { id: string; state: LocalJobState } {
    const id = `${this.idPrefix}_${++this.counter}_${Date.now()}`
    const state: LocalJobState = {
      items,
      options,
      results: [],
      status: 'pending',
      createdAt: new Date(),
    }
    this.jobs.set(id, state)
    return { id, state }
  }

  get(id: string): LocalJobState {
    const state = this.jobs.get(id)
    if (!state) {
      throw new Error(`Batch not found: ${id}`)
    }
    return state
  }

  has(id: string): boolean {
    return this.jobs.has(id)
  }

  /** Build a `BatchJob` snapshot for a tracked job. */
  snapshot(id: string, provider: BatchJob['provider']): BatchJob {
    const state = this.get(id)
    const completedItems = state.results.filter((r) => r.status === 'completed').length
    const failedItems = state.results.filter((r) => r.status === 'failed').length

    return {
      id,
      provider,
      status: state.status,
      totalItems: state.items.length,
      completedItems,
      failedItems,
      createdAt: state.createdAt,
      ...(state.completedAt && { completedAt: state.completedAt }),
    }
  }

  /**
   * Wait for a tracked job to reach a terminal status by polling its in-memory
   * state. Adapters that drive the state machine in a background promise can
   * call this from `waitForCompletion`.
   */
  async waitForCompletion(id: string, pollInterval = 1000): Promise<BatchResult[]> {
    const state = this.get(id)
    while (
      state.status !== 'completed' &&
      state.status !== 'failed' &&
      state.status !== 'cancelled'
    ) {
      await sleep(pollInterval)
    }
    return state.results
  }

  /** For tests: drop everything. */
  clear(): void {
    this.jobs.clear()
    this.counter = 0
  }
}

// ============================================================================
// JSON-Schema conversion (used by every adapter)
// ============================================================================

/** The JSON Schema of a Zod schema, with its descriptions and options */
export function zodToJsonSchema(schema: ZodTypeAny): Record<string, unknown> {
  const { $schema: _version, ...rest } = zodSchema(schema).jsonSchema as Record<string, unknown>
  return rest
}

/**
 * The prompt of an item, with its schema in it if it has one. For providers without a field for a
 * schema that all their models know: without this, the model never learns which fields it should give.
 */
export function promptWithSchema({ prompt, schema }: BatchItem): string {
  if (!schema) return prompt
  const json = JSON.stringify(zodToJsonSchema(convertSchema(schema)))
  return `${prompt}\n\nAnswer only with JSON that fits this JSON schema: ${json}`
}

// ============================================================================
// JSON parsing (used by every adapter that returns raw text)
// ============================================================================

/**
 * The code block that is the answer: many models put JSON into one. There can be text around it, but
 * only for an object or an array, because a single word in a block can be an example. From the first
 * fence to the last, because a text in the JSON can have a fence too. So two blocks are no JSON.
 */
function codeBlock(text: string): string | undefined {
  const start = text.indexOf('```')
  const end = text.lastIndexOf('```')
  if (end <= start) return undefined
  const block = text
    .slice(start + 3, end)
    .replace(/^json\b/i, '')
    .trim()
  const around = text.slice(0, start) + text.slice(end + 3)
  return !around.trim() || /^[{[]/.test(block) ? block : undefined
}

/**
 * Try to parse `text` as JSON when it looks like JSON or a schema is expected,
 * otherwise return the text unchanged. Never throws.
 */
export function tryParseJson(text: string | undefined, expectJson = false): unknown {
  if (!text) return text
  const trimmed = text.trim()
  const looksLikeJson = trimmed.startsWith('{') || trimmed.startsWith('[')
  if (!expectJson && !looksLikeJson) return text
  for (const json of [text, expectJson ? codeBlock(text) : undefined]) {
    try {
      if (json !== undefined) return JSON.parse(json)
    } catch {
      // Not this one
    }
  }
  return text
}

/** The lines of a JSONL file, which is empty or ends with a line break */
export function jsonLines(content: string): string[] {
  return content.split('\n').filter((line) => line.trim() !== '')
}

// ============================================================================
// Misc
// ============================================================================

/** Promise-based setTimeout. */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
