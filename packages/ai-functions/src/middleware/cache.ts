/**
 * cacheMiddleware — content-addressable cache for `wrapLanguageModel`
 *
 * Implements the AI SDK cookbook's local-caching-middleware pattern
 * (https://ai-sdk.dev/cookbook/node/local-caching-middleware) on top of the
 * AI SDK 6 `LanguageModelV3Middleware` shape:
 *
 * - **Hit derivation:** content-hash of `{ prompt, modelId, responseFormat }`
 *   so a schema change (responseFormat.type === 'json' carries a `schema`
 *   JSONSchema7) invalidates the entry. Generation parameters (temperature,
 *   topP, etc.) are deliberately *not* part of the key for the eval-fixture
 *   use case — flipping temperature shouldn't blow up a 5x verify-time win.
 *   Callers who want strict keying should pass a custom `keyHash`.
 *
 * - **Stream support:** cached entries store the `LanguageModelV3StreamPart[]`
 *   array; `wrapStream` replays them via `simulateReadableStream` so consumers
 *   see the same chunked event sequence on a hit. (`wrapGenerate` is the
 *   common path; both share the same cache map, but a stream has its own key.)
 *
 * - **Complete answers only:** an answer that was cut off, failed or was stopped is not kept, so a
 *   new try asks the model again.
 *
 * - **TTL:** 24h default, configurable via `ttlMs`. Entries past TTL are
 *   evicted on access (lazy expiry — no background timer).
 *
 * - **Pluggable store:** in-memory default (Map-backed); `'disk'` writes to
 *   a JSON file at `.cache/v3-eval-cache.json` for cross-process fixture
 *   sharing. Disk reads/writes are best-effort — IO failures fall through
 *   to the wrapped model.
 *
 * - **Env gate:** honors `process.env.V3_EVAL_CACHE`. When unset/empty, the
 *   middleware short-circuits to a passthrough — useful for production where
 *   cache hits would be incorrect but the operator wants the same wrap chain.
 *   Set to `'1'` (or any truthy non-empty string) to enable.
 *
 * @packageDocumentation
 */

import { simulateReadableStream } from 'ai'
import { currentCall } from '../budget-context.js'
import type {
  LanguageModelV3CallOptions,
  LanguageModelV3GenerateResult,
  LanguageModelV3Middleware,
  LanguageModelV3StreamPart,
  LanguageModelV3StreamResult,
} from '@ai-sdk/provider'
import { hashKey } from '../cache.js'
import { sentEnd, type SentEnd } from '../blocked-answer.js'
import { blockedErrorOf, cutOffReason } from '../output-limit.js'

// ============================================================================
// Types
// ============================================================================

/** Cached payload — both generate result and stream chunks under one key. */
interface CacheEntry {
  /** Result captured from `doGenerate`. Absent if the entry came from a stream call. */
  generateResult?: LanguageModelV3GenerateResult
  /** Stream chunks captured from `doStream` (replayed via simulateReadableStream). */
  streamChunks?: LanguageModelV3StreamPart[]
  /** Insert epoch ms — drives TTL eviction. */
  createdAt: number
}

/** Pluggable cache store for cached LLM results. */
export interface CacheMiddlewareStore {
  get(key: string): CacheEntry | undefined
  set(key: string, value: CacheEntry): void
  delete(key: string): void
}

/** Options for {@link cacheMiddleware}. */
export interface CacheMiddlewareOptions {
  /**
   * Cache backend. `'memory'` uses a process-local Map; `'disk'` writes to
   * `.cache/v3-eval-cache.json` for cross-process fixture sharing. A custom
   * {@link CacheMiddlewareStore} can be passed instead.
   *
   * @default 'memory'
   */
  store?: 'memory' | 'disk' | CacheMiddlewareStore
  /**
   * TTL in milliseconds. Entries older than `ttlMs` are evicted on access.
   *
   * @default 86_400_000 (24h)
   */
  ttlMs?: number
  /**
   * Custom hash function for cache keys. Defaults to a stable hash of
   * `{ prompt, modelId, responseFormat }`. The key of a stream gets `:stream` at its end.
   */
  keyHash?: (params: LanguageModelV3CallOptions, modelId: string) => string
  /**
   * Optional override for the env gate. When `false`, the middleware acts
   * as a passthrough regardless of `V3_EVAL_CACHE`. When `true`, always
   * caches. Defaults to `process.env.V3_EVAL_CACHE` truthy-check.
   */
  enabled?: boolean
  /** Optional custom path for the disk store (defaults to `.cache/v3-eval-cache.json`). */
  diskPath?: string
}

// ============================================================================
// Stores
// ============================================================================

class MemoryStore implements CacheMiddlewareStore {
  private readonly map: Map<string, CacheEntry> = new Map()
  get(key: string): CacheEntry | undefined {
    return this.map.get(key)
  }
  set(key: string, value: CacheEntry): void {
    this.map.set(key, value)
  }
  delete(key: string): void {
    this.map.delete(key)
  }
}

/** The bytes of a `Uint8Array` (`{"0":1}`) or a `Buffer` (`{"type":"Buffer","data":[1]}`) in JSON */
function reviveBytes(json: object): Uint8Array {
  const bytes = 'data' in json && Array.isArray(json.data) ? json.data : Object.values(json)
  return Uint8Array.from(bytes)
}

/**
 * Restores the dates and bytes of an entry, which JSON turned into strings and plain objects.
 * Throws if it is not an entry.
 */
function revive(entry: CacheEntry): CacheEntry {
  const { generateResult, streamChunks, createdAt } = entry
  const parts: unknown = generateResult ? generateResult.content : streamChunks
  const end = generateResult ?? streamChunks?.find((chunk) => chunk.type === 'finish')
  if (
    typeof createdAt !== 'number' ||
    !Array.isArray(parts) ||
    !parts.every((part) => typeof part?.type === 'string') ||
    generateResult?.content.some((part) => part.type === 'text' && typeof part.text !== 'string') ||
    typeof end?.usage !== 'object' ||
    !end.usage ||
    !end.finishReason
  ) {
    throw new Error('Malformed cache entry')
  }
  const metadata = [
    generateResult?.response,
    ...(streamChunks?.filter((chunk) => chunk.type === 'response-metadata') ?? []),
  ]
  for (const item of metadata) {
    if (item?.timestamp !== undefined) item.timestamp = new Date(item.timestamp)
  }
  for (const part of [...(generateResult?.content ?? []), ...(streamChunks ?? [])]) {
    if (part.type === 'file' && typeof part.data !== 'string') {
      part.data = reviveBytes(part.data)
    }
  }
  return entry
}

/**
 * Disk-backed store. Best-effort — JSON parse / write errors fall through
 * silently so a corrupt cache file never blocks an LLM call. The whole map
 * is rewritten on each `set` (cheap for the eval-fixture use case which is
 * dominated by reads).
 */
class DiskStore implements CacheMiddlewareStore {
  private readonly path: string
  private cache: Map<string, CacheEntry> | null = null

  constructor(path: string) {
    this.path = path
  }

  private load(): Map<string, CacheEntry> {
    if (this.cache !== null) return this.cache
    this.cache = new Map()
    try {
      const fs = process.getBuiltinModule('node:fs')
      if (fs.existsSync(this.path)) {
        const raw = fs.readFileSync(this.path, 'utf-8')
        const parsed = JSON.parse(raw) as Record<string, CacheEntry>
        for (const [k, v] of Object.entries(parsed)) {
          try {
            this.cache.set(k, revive(v))
          } catch {
            // Only this entry is lost
          }
        }
      }
    } catch {
      // best-effort
    }
    return this.cache
  }

  private flush(): void {
    if (this.cache === null) return
    try {
      const fs = process.getBuiltinModule('node:fs')
      const path = process.getBuiltinModule('node:path')
      const dir = path.dirname(this.path)
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true })
      }
      const obj = Object.fromEntries(this.cache)
      fs.writeFileSync(this.path, JSON.stringify(obj), 'utf-8')
    } catch {
      // best-effort
    }
  }

  get(key: string): CacheEntry | undefined {
    return this.load().get(key)
  }

  set(key: string, value: CacheEntry): void {
    this.load().set(key, value)
    this.flush()
  }

  delete(key: string): void {
    this.load().delete(key)
    this.flush()
  }
}

// ============================================================================
// Helpers
// ============================================================================

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000

function defaultKeyHash(params: LanguageModelV3CallOptions, modelId: string): string {
  // Stable hash of prompt + model + responseFormat (which carries the
  // schema for object generation). Generation knobs are deliberately
  // excluded so the eval-fixture cache survives temperature tweaks.
  return hashKey({
    prompt: params.prompt,
    modelId,
    responseFormat: params.responseFormat,
  })
}

/** Tells the budget of `withBudget()` that this answer costs nothing */
function markCached(): void {
  const call = currentCall()
  if (call?.isRequest) call.isCached = true
}

function envGateEnabled(): boolean {
  const v = process.env['V3_EVAL_CACHE']
  return typeof v === 'string' && v.length > 0
}

function isExpired(entry: CacheEntry, ttlMs: number): boolean {
  return Date.now() - entry.createdAt > ttlMs
}

/**
 * Whether the model got to the end of its answer. The limit of output tokens is no part of the key, so
 * a cut-off answer would come back also with a higher limit. A blocked answer is none.
 *
 * @param sent - What the provider sent in a stream, which the entry does not have
 */
function isComplete({ generateResult, streamChunks }: CacheEntry, sent?: SentEnd): boolean {
  if (streamChunks?.some((chunk) => chunk.type === 'error')) return false
  const end = generateResult ?? streamChunks?.find((chunk) => chunk.type === 'finish')
  if (!end) return false
  // A model of an older version gives only a text
  const reason = end.finishReason as string | Partial<typeof end.finishReason> | undefined
  const { unified, raw } = typeof reason === 'object' ? reason : { unified: reason, raw: undefined }
  if (unified === 'error') return false
  // What a stream can end with when its connection closed too early
  const isUnknown =
    reason === 'unknown' || (typeof reason === 'object' && unified === 'other' && !raw)
  if (streamChunks && isUnknown) return false
  const response = generateResult?.response
  const known = {
    finishReason: unified,
    rawFinishReason: raw,
    sent,
    ...(response && { response }),
  }
  return !cutOffReason(known) && !blockedErrorOf(known)
}

// ============================================================================
// Middleware
// ============================================================================

/**
 * Build a cache middleware for `wrapLanguageModel`. Wraps `doGenerate` and
 * `doStream`; on a hit replays the cached payload, on a miss invokes the
 * downstream model and stores the result.
 *
 * Composition note: install **before** budget/trace so cache hits don't
 * pay the downstream model cost (the trace/budget middleware still see the
 * payload via the wrapped result they observe in their own `wrapGenerate`).
 *
 * @example
 * ```ts
 * import { wrapLanguageModel } from 'ai'
 * import { cacheMiddleware } from 'ai-functions'
 *
 * const model = wrapLanguageModel({
 *   model: openai('gpt-4o'),
 *   middleware: cacheMiddleware({ store: 'disk', ttlMs: 86_400_000 }),
 * })
 * ```
 */
export function cacheMiddleware(options: CacheMiddlewareOptions = {}): LanguageModelV3Middleware {
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS
  const keyHash = options.keyHash ?? defaultKeyHash
  const store: CacheMiddlewareStore =
    options.store === undefined || options.store === 'memory'
      ? new MemoryStore()
      : options.store === 'disk'
      ? new DiskStore(options.diskPath ?? '.cache/v3-eval-cache.json')
      : options.store
  const enabled = options.enabled ?? envGateEnabled()

  return {
    specificationVersion: 'v3',
    async wrapGenerate({ doGenerate, params, model }) {
      if (!enabled) return doGenerate()
      const key = keyHash(params, model.modelId)
      const cached = store.get(key)
      if (cached !== undefined) {
        if (isExpired(cached, ttlMs)) {
          store.delete(key)
        } else if (cached.generateResult !== undefined && isComplete(cached)) {
          markCached()
          return cached.generateResult
        }
      }
      const result = await doGenerate()
      const entry = { generateResult: result, createdAt: Date.now() }
      if (isComplete(entry)) store.set(key, entry)
      return result
    },
    async wrapStream({ doStream, params, model }) {
      if (!enabled) return doStream()
      // Not the key of a generated answer, which would overwrite this one
      const key = `${keyHash(params, model.modelId)}:stream`
      const cached = store.get(key)
      if (cached !== undefined) {
        if (isExpired(cached, ttlMs)) {
          store.delete(key)
        } else if (cached.streamChunks !== undefined && isComplete(cached)) {
          markCached()
          // Replay cached chunks via simulateReadableStream so consumers
          // see the same async iteration shape as a fresh call.
          const replay: LanguageModelV3StreamResult = {
            stream: simulateReadableStream<LanguageModelV3StreamPart>({
              chunks: cached.streamChunks,
              initialDelayInMs: 0,
              chunkDelayInMs: 0,
            }),
          }
          return replay
        }
      }
      const result = await doStream()
      // Tee the stream: forward to caller, accumulate for cache.
      const chunks: LanguageModelV3StreamPart[] = []
      let sent: SentEnd | undefined
      const transformedStream = result.stream.pipeThrough(
        new TransformStream<LanguageModelV3StreamPart, LanguageModelV3StreamPart>({
          transform(chunk, controller) {
            // streamText() always asks for what the provider sent, which would double the entry
            if (chunk.type === 'raw') sent = sentEnd(chunk.rawValue, sent)
            else chunks.push(chunk)
            controller.enqueue(chunk)
          },
          flush() {
            const entry = { streamChunks: chunks, createdAt: Date.now() }
            if (isComplete(entry, sent)) store.set(key, entry)
          },
        })
      )
      return {
        ...result,
        stream: transformedStream,
      }
    },
  }
}
