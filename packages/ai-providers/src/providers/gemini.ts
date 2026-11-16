/**
 * Gemini embeddings (Google AI Studio API).
 *
 * `createGeminiEmbedder()` returns an object with `embedTexts(texts)`, the
 * shape ai-database's `EmbeddingProvider` expects, so it plugs straight into
 * `createMemoryProvider({ embeddingProvider })` or `DB(schema, { embeddingProvider })`
 * (wrap it in ai-database's `withEmbeddingCache` so no text is paid for twice).
 *
 * Facts from the Gemini API embeddings docs (checked 2026-11-15,
 * https://ai.google.dev/gemini-api/docs/embeddings):
 *
 * - model id `gemini-embedding-2` (multimodal; `gemini-embedding-001` is the
 *   older text-only model)
 * - 3072 dimensions by default; `outputDimensionality` from 128 to 3072
 *   (768, 1536 and 3072 recommended); gemini-embedding-2 re-normalises a
 *   reduced output, so a 1536 vector is unit length
 * - 8,192 input tokens per text
 * - no `taskType` for gemini-embedding-2: a task is stated as a text prefix,
 *   e.g. `task: sentence similarity | query: {content}` (see `prefix`)
 * - `POST /v1beta/models/{model}:batchEmbedContents`, key in `x-goog-api-key`
 * - price (pricing page, same date): $0.20 per 1M text input tokens; $0.10
 *   through the Batch API
 *
 * Vertex AI is not implemented. It needs a project id, a location, and an
 * OAuth access token (Application Default Credentials or a service account)
 * instead of an API key, and a different host
 * (`{location}-aiplatform.googleapis.com`). The request is made in one place,
 * {@link GeminiTransport}, so a Vertex transport can be added behind the same
 * embedder without touching batching, retries or callers.
 *
 * @packageDocumentation
 */

/** The default Gemini embedding model. */
export const DEFAULT_GEMINI_EMBEDDING_MODEL = 'gemini-embedding-2'

/** gemini-embedding-2's native output size. */
export const GEMINI_EMBEDDING_NATIVE_DIMENSIONS = 3072

/** The output size this embedder requests unless told otherwise. */
export const DEFAULT_GEMINI_EMBEDDING_DIMENSIONS = 1536

/** Maximum input tokens per text for gemini-embedding-2. */
export const GEMINI_EMBEDDING_MAX_INPUT_TOKENS = 8192

/**
 * Env vars read for the AI Studio key, in order. The estate uses the first
 * two; `GEMINI_API_KEY` is Google's own convention.
 */
export const GEMINI_API_KEY_ENV_VARS = [
  'GOOGLE_GENERATIVE_AI_API_KEY',
  'GOOGLE_AI_STUDIO_API_KEY',
  'GEMINI_API_KEY',
] as const

const AI_STUDIO_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta'

/** Thresholds calibrated for one model and setting (ai-database's MatchThresholds). */
export interface GeminiMatchThresholds {
  find: number
  judgeFloor?: number
}

/**
 * Find-or-create thresholds for gemini-embedding-2 at 1536 dimensions with no
 * prefix, embedding "name: definition". Model- and setting-specific: a
 * different model, dimension or prefix needs its own.
 *
 * `null` means not yet calibrated: ai-database then escalates every fuzzy
 * match (exact key and name matches still link) unless the schema or
 * `DB(schema, { matching })` sets thresholds. Set from a run of
 * prototype/cascade/calibrate.ts in apis.directory against the prototype's
 * reconciliation record.
 */
export const GEMINI_EMBEDDING_2_THRESHOLDS: GeminiMatchThresholds | null = null

/** One batch request to the embeddings API. */
export interface GeminiEmbedRequest {
  model: string
  texts: string[]
  dimensions?: number
}

/**
 * Where the request goes. The AI Studio transport is built in; a Vertex AI
 * transport would implement the same signature.
 */
export type GeminiTransport = (request: GeminiEmbedRequest) => Promise<number[][]>

/** Raised for a failed embedding request; never carries the key. */
export class GeminiEmbeddingError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
    this.name = 'GeminiEmbeddingError'
  }
}

/** Read the AI Studio key from the environment, or undefined. */
export function geminiApiKeyFromEnv(
  env: Record<string, string | undefined> | undefined = typeof process !== 'undefined'
    ? process.env
    : undefined
): string | undefined {
  if (!env) return undefined
  for (const name of GEMINI_API_KEY_ENV_VARS) {
    const value = env[name]
    if (value && value.trim()) return value.trim()
  }
  return undefined
}

/** The Google AI Studio transport: `batchEmbedContents` with an API key. */
export function aiStudioTransport(options: {
  apiKey: string
  baseUrl?: string
  fetch?: typeof fetch
}): GeminiTransport {
  const base = (options.baseUrl ?? AI_STUDIO_BASE_URL).replace(/\/+$/, '')
  return async ({ model, texts, dimensions }) => {
    const doFetch = options.fetch ?? globalThis.fetch
    const response = await doFetch(`${base}/models/${model}:batchEmbedContents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': options.apiKey },
      body: JSON.stringify({
        requests: texts.map((text) => ({
          model: `models/${model}`,
          content: { parts: [{ text }] },
          ...(dimensions !== undefined ? { outputDimensionality: dimensions } : {}),
        })),
      }),
    })
    if (!response.ok) {
      const body = (await response.text().catch(() => '')).slice(0, 300)
      throw new GeminiEmbeddingError(
        `Gemini embeddings request failed (${response.status}): ${body}`,
        response.status
      )
    }
    const json = (await response.json()) as { embeddings?: Array<{ values?: number[] }> }
    const vectors = (json.embeddings ?? []).map((e) => e.values)
    if (vectors.length !== texts.length || vectors.some((v) => !Array.isArray(v) || !v.length)) {
      throw new GeminiEmbeddingError(
        `Gemini returned ${vectors.length} embeddings for ${texts.length} texts`
      )
    }
    return vectors as number[][]
  }
}

/** gemini-embedding-2 text input, standard tier, USD per 1M tokens (pricing page, 2026-11-15). */
export const GEMINI_EMBEDDING_2_USD_PER_M_TOKENS = 0.2

/** Options for {@link createGeminiEmbedder}. */
export interface GeminiEmbedderOptions {
  /** API key; defaults to the first of {@link GEMINI_API_KEY_ENV_VARS} that is set. */
  apiKey?: string
  /** Model id (default `gemini-embedding-2`). */
  model?: string
  /** `outputDimensionality`, 128 to 3072 (default 1536). */
  dimensions?: number
  /**
   * Text prepended to every input, stating the task (gemini-embedding-2 has
   * no taskType), e.g. `'task: sentence similarity | query: '`. Part of the
   * embedder's `model` id, so cached vectors never mix prefixes.
   */
  prefix?: string
  /** Texts per request (default 100). */
  batchSize?: number
  /** Retries on 429 / 5xx / network errors, with exponential backoff (default 3). */
  retries?: number
  /** Base delay for backoff in ms (default 500). */
  retryDelayMs?: number
  /**
   * Override thresholds (default: the calibrated ones for the default
   * setting; `null`, uncalibrated, for any other model, dimension or prefix).
   */
  thresholds?: GeminiMatchThresholds | null
  /** Injectable HTTP layer (tests stub this; default global fetch). */
  fetch?: typeof fetch
  /** API base URL (default the AI Studio v1beta endpoint). */
  baseUrl?: string
  /** Replace the transport entirely (e.g. a Vertex AI transport). */
  transport?: GeminiTransport
  /**
   * Input price in USD per million tokens, for a spend ledger's estimate
   * (default {@link GEMINI_EMBEDDING_2_USD_PER_M_TOKENS}).
   */
  usdPerMInputTokens?: number
}

/** Running totals for one embedder. */
export interface GeminiEmbedderUsage {
  requests: number
  texts: number
  characters: number
}

/** The embedder: an ai-database EmbeddingProvider plus usage counters. */
export interface GeminiEmbedder {
  /** Cache identity: model, dimensions and prefix (`gemini-embedding-2@1536`). */
  readonly model: string
  readonly dimensions: number
  readonly thresholds: GeminiMatchThresholds | null
  /** Input price in USD per million tokens (a ledger estimates a call from it). */
  readonly usdPerMInputTokens: number
  embedTexts(texts: string[]): Promise<{ embeddings: number[][] }>
  usage(): GeminiEmbedderUsage
}

function shortHash(text: string): string {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0
  return h.toString(16)
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function retryable(err: unknown): boolean {
  if (err instanceof GeminiEmbeddingError) {
    return err.status === undefined ? false : err.status === 429 || err.status >= 500
  }
  return err instanceof TypeError // fetch network failure
}

/**
 * Create a Gemini embedder. Throws at once if no key is given or found, so a
 * misconfigured run fails before it starts rather than mid-cascade.
 */
export function createGeminiEmbedder(options: GeminiEmbedderOptions = {}): GeminiEmbedder {
  const modelId = options.model ?? DEFAULT_GEMINI_EMBEDDING_MODEL
  const dimensions = options.dimensions ?? DEFAULT_GEMINI_EMBEDDING_DIMENSIONS
  if (!Number.isInteger(dimensions) || dimensions < 128 || dimensions > 3072) {
    throw new RangeError(`dimensions must be an integer from 128 to 3072, got ${dimensions}`)
  }
  const batchSize = Math.max(1, options.batchSize ?? 100)
  const retries = Math.max(0, options.retries ?? 3)
  const retryDelayMs = options.retryDelayMs ?? 500
  const prefix = options.prefix ?? ''

  let transport = options.transport
  if (!transport) {
    const apiKey = options.apiKey ?? geminiApiKeyFromEnv()
    if (!apiKey) {
      throw new GeminiEmbeddingError(
        `No Gemini API key: pass apiKey or set one of ${GEMINI_API_KEY_ENV_VARS.join(', ')}`
      )
    }
    transport = aiStudioTransport({
      apiKey,
      ...(options.baseUrl !== undefined ? { baseUrl: options.baseUrl } : {}),
      ...(options.fetch !== undefined ? { fetch: options.fetch } : {}),
    })
  }
  const send = transport

  const usage: GeminiEmbedderUsage = { requests: 0, texts: 0, characters: 0 }
  const isDefaultSetting =
    modelId === DEFAULT_GEMINI_EMBEDDING_MODEL &&
    dimensions === DEFAULT_GEMINI_EMBEDDING_DIMENSIONS &&
    prefix === ''
  const thresholds =
    options.thresholds !== undefined
      ? options.thresholds
      : isDefaultSetting
      ? GEMINI_EMBEDDING_2_THRESHOLDS
      : null

  async function sendWithRetry(texts: string[]): Promise<number[][]> {
    for (let attempt = 0; ; attempt++) {
      try {
        usage.requests++
        return await send({ model: modelId, texts, dimensions })
      } catch (err) {
        if (attempt >= retries || !retryable(err)) throw err
        await sleep(retryDelayMs * 2 ** attempt)
      }
    }
  }

  const embedder: GeminiEmbedder = {
    model: `${modelId}@${dimensions}${prefix ? `+p${shortHash(prefix)}` : ''}`,
    dimensions,
    thresholds,
    usdPerMInputTokens: options.usdPerMInputTokens ?? GEMINI_EMBEDDING_2_USD_PER_M_TOKENS,
    async embedTexts(texts: string[]): Promise<{ embeddings: number[][] }> {
      const embeddings: number[][] = []
      for (let i = 0; i < texts.length; i += batchSize) {
        const chunk = texts.slice(i, i + batchSize).map((t) => prefix + t)
        const vectors = await sendWithRetry(chunk)
        usage.texts += chunk.length
        usage.characters += chunk.reduce((sum, t) => sum + t.length, 0)
        embeddings.push(...vectors)
      }
      return { embeddings }
    },
    usage: () => ({ ...usage }),
  }
  return embedder
}

// Judges for find-or-create (structured output, and the Decisions API).
export * from './gemini-judge.js'
