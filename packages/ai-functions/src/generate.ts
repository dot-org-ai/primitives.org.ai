/**
 * AI Generation functions with automatic model resolution and routing
 *
 * Wraps AI SDK generateObject and generateText with smart model routing:
 * - Simple aliases: 'opus', 'sonnet', 'gpt-4o'
 * - Full IDs: 'anthropic/claude-sonnet-4.5'
 * - Auto-routes to native SDKs for openai/anthropic/google
 *
 * @packageDocumentation
 */

import {
  generateText as sdkGenerateText,
  streamText as sdkStreamText,
  Output,
  type GenerateTextResult,
  type StreamTextResult,
  type LanguageModel,
} from 'ai'
import { schema as convertSchema, type SimpleSchema } from './schema.js'
import { isZodSchema } from './type-guards.js'
import type { ZodTypeAny } from 'zod'
import { zodToJsonSchema } from 'zod-to-json-schema'
import {
  approxTokenCount,
  cachedCall,
  priceTokens,
  responseCacheKey,
  type ResponseCacheStore,
  type SpendLedger,
  type SpendUsage,
  type Upstream,
} from 'ai-providers/ledger'

type ModelArg = string | LanguageModel
type SchemaArg = ZodTypeAny | SimpleSchema

interface GenerateObjectOptions<T> {
  model: ModelArg
  schema: T
  prompt?: string
  messages?: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>
  system?: string
  mode?: 'auto' | 'json' | 'tool'
  maxTokens?: number
  temperature?: number
  topP?: number
  topK?: number
  presencePenalty?: number
  frequencyPenalty?: number
  seed?: number
  maxRetries?: number
  abortSignal?: AbortSignal
  headers?: Record<string, string>
  experimental_telemetry?: {
    isEnabled?: boolean
    functionId?: string
    metadata?: Record<string, string>
  }
  /**
   * The run's shared spend ledger: the call is estimated and refused before
   * it is made if it would pass the ceiling (or, in replay mode, if it is not
   * cached); what it cost is recorded under kind `generate`.
   */
  ledger?: SpendLedger
  /** A response cache: the same model, schema, prompt and settings answer from it, free. */
  cache?: ResponseCacheStore<CachedGeneration>
  /** Per-million token prices; without them a call is recorded at $0. */
  pricing?: { inputPerM: number; outputPerM?: number }
  /** Part of the cache key: bump it when a prompt template or schema changes meaning. */
  cacheVersion?: string
  /** Inputs the answer rests on beyond the prompt, recorded beside it in the cache. */
  upstream?: Upstream
  /** What the call is about, for the spend log. */
  label?: string
}

/** What {@link generateObject} keeps in a response cache. */
export interface CachedGeneration {
  object: unknown
  spend: SpendUsage
}

/**
 * Tokens from any usage spelling the AI SDK versions use: `inputTokens` /
 * `outputTokens` (numbers, or AI SDK 6's `{ total }` objects) and
 * `promptTokens` / `completionTokens`.
 */
export function normalizeUsage(usage: unknown): { inputTokens: number; outputTokens: number } {
  const u = (usage ?? {}) as Record<string, unknown>
  const read = (...names: string[]): number => {
    for (const name of names) {
      const v = u[name]
      if (typeof v === 'number' && Number.isFinite(v)) return v
      if (v && typeof v === 'object') {
        const total = (v as { total?: unknown }).total
        if (typeof total === 'number' && Number.isFinite(total)) return total
      }
    }
    return 0
  }
  return {
    inputTokens: read('inputTokens', 'promptTokens'),
    outputTokens: read('outputTokens', 'completionTokens'),
  }
}

interface GenerateTextOptions {
  model: ModelArg
  prompt?: string
  messages?: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>
  system?: string
  maxTokens?: number
  temperature?: number
  topP?: number
  topK?: number
  presencePenalty?: number
  frequencyPenalty?: number
  seed?: number
  maxRetries?: number
  abortSignal?: AbortSignal
  headers?: Record<string, string>
  tools?: Record<string, unknown>
  toolChoice?: 'auto' | 'none' | 'required' | { type: 'tool'; toolName: string }
  maxSteps?: number
  experimental_telemetry?: {
    isEnabled?: boolean
    functionId?: string
    metadata?: Record<string, string>
  }
}

/**
 * Resolve model string to LanguageModel instance
 * Uses ai-providers for model routing with Cloudflare AI Gateway support
 */
async function resolveModel(modelArg: ModelArg): Promise<LanguageModel> {
  // Already a LanguageModel instance
  if (typeof modelArg !== 'string') {
    return modelArg
  }

  // Use ai-providers for model resolution
  const { model } = await import('ai-providers')
  return model(modelArg)
}

/**
 * Convert schema to Zod if needed
 */
function resolveSchema(schemaArg: SchemaArg): ZodTypeAny {
  if (isZodSchema(schemaArg)) {
    return schemaArg
  }
  return convertSchema(schemaArg as SimpleSchema)
}

/**
 * Generate a typed object from a prompt using AI
 *
 * Automatically resolves model aliases and routes to the best provider.
 * Supports both Zod schemas and simplified schema syntax.
 *
 * @example
 * ```ts
 * import { generateObject } from 'ai-functions'
 *
 * // Simplified schema syntax
 * const { object } = await generateObject({
 *   model: 'sonnet',
 *   schema: {
 *     recipe: {
 *       name: 'What is the recipe name?',
 *       type: 'food | drink | dessert',
 *       ingredients: ['List all ingredients'],
 *       steps: ['List all cooking steps'],
 *     },
 *   },
 *   prompt: 'Generate a lasagna recipe.',
 * })
 *
 * // Zod schema also works
 * import { z } from 'zod'
 * const { object } = await generateObject({
 *   model: 'sonnet',
 *   schema: z.object({
 *     name: z.string(),
 *     ingredients: z.array(z.string()),
 *   }),
 *   prompt: 'Generate a lasagna recipe.',
 * })
 * ```
 */
export async function generateObject<T>(options: GenerateObjectOptions<T>): Promise<{
  object: T
  usage?: unknown
  warnings?: unknown[] | undefined
  /** Tokens and cost as recorded (when a ledger, cache or pricing was given). */
  spend?: SpendUsage
  /** Answered from the response cache. */
  cached?: boolean
}> {
  const schema = resolveSchema(options.schema as SchemaArg)
  const {
    schema: _schema,
    mode: _mode,
    ledger,
    cache,
    pricing,
    cacheVersion,
    upstream,
    label,
    ...rest
  } = options
  const call = async () => {
    const model = await resolveModel(options.model)
    // Using unknown cast for SDK compatibility - the AI SDK has complex type unions
    return sdkGenerateText({
      ...rest,
      model,
      output: Output.object({ schema }),
    } as unknown as Parameters<typeof sdkGenerateText>[0])
  }
  if (!ledger && !cache && !pricing) {
    const result = await call()
    return { object: result.output as T, usage: result.usage, warnings: result.warnings }
  }

  const modelId =
    typeof options.model === 'string'
      ? options.model
      : String((options.model as { modelId?: unknown }).modelId ?? 'model')
  const request = {
    schema: zodToJsonSchema(schema),
    prompt: options.prompt,
    messages: options.messages,
    system: options.system,
    maxTokens: options.maxTokens,
    temperature: options.temperature,
    topP: options.topP,
    topK: options.topK,
    seed: options.seed,
  }
  const rates = pricing ?? { inputPerM: 0, outputPerM: 0 }
  const estimateUsd = priceTokens(
    {
      inputTokens: approxTokenCount(JSON.stringify(request)),
      outputTokens: options.maxTokens ?? 1000,
    },
    rates
  )
  let raw: { usage?: unknown; warnings?: unknown[] | undefined } = {}
  const { value, cached } = await cachedCall<CachedGeneration>({
    ...(ledger ? { ledger } : {}),
    ...(cache ? { cache } : {}),
    ...(upstream ? { upstream } : {}),
    ...(label ? { label } : {}),
    kind: 'generate',
    model: modelId,
    key: responseCacheKey(`generate:${modelId}@${cacheVersion ?? ''}`, request),
    estimateUsd,
    call: async () => {
      const result = await call()
      raw = { usage: result.usage, warnings: result.warnings }
      const tokens = normalizeUsage(result.usage)
      const spend = { ...tokens, costUsd: priceTokens(tokens, rates) }
      return { value: { object: result.output, spend }, usage: spend }
    },
  })
  return {
    object: value.object as T,
    ...(cached ? {} : raw),
    spend: value.spend,
    cached,
  }
}

/**
 * Generate text from a prompt using AI
 *
 * Automatically resolves model aliases and routes to the best provider.
 *
 * @example
 * ```ts
 * import { generateText } from 'ai-functions'
 *
 * const { text } = await generateText({
 *   model: 'opus',  // → anthropic/claude-opus-4.5
 *   prompt: 'Write a haiku about programming.',
 * })
 *
 * // With tools
 * const { text, toolResults } = await generateText({
 *   model: 'gpt-4o',  // → openai/gpt-4o
 *   prompt: 'What is the weather in San Francisco?',
 *   tools: { ... },
 *   maxSteps: 5,
 * })
 * ```
 */
export async function generateText(
  options: GenerateTextOptions
): Promise<Awaited<ReturnType<typeof sdkGenerateText>>> {
  const model = await resolveModel(options.model)
  return sdkGenerateText({
    ...options,
    model,
  } as Parameters<typeof sdkGenerateText>[0])
}

/**
 * Stream a typed object from a prompt using AI
 *
 * @example
 * ```ts
 * import { streamObject } from 'ai-functions'
 *
 * const { partialObjectStream } = streamObject({
 *   model: 'sonnet',
 *   schema: { story: 'Write a creative story' },
 *   prompt: 'Write a short story.',
 * })
 *
 * for await (const partial of partialObjectStream) {
 *   console.log(partial.story)
 * }
 * ```
 */
export async function streamObject<T>(
  options: GenerateObjectOptions<T>
): Promise<{ partialObjectStream: AsyncIterable<T> }> {
  const model = await resolveModel(options.model)
  const schema = resolveSchema(options.schema as SchemaArg)
  const {
    schema: _schema,
    mode: _mode,
    ledger: _ledger,
    cache: _cache,
    pricing: _pricing,
    cacheVersion: _cacheVersion,
    upstream: _upstream,
    label: _label,
    ...rest
  } = options
  // Using unknown cast for SDK compatibility - the AI SDK has complex type unions
  const result = await sdkStreamText({
    ...rest,
    model,
    output: Output.object({ schema }),
  } as unknown as Parameters<typeof sdkStreamText>[0])
  return {
    partialObjectStream: result.partialOutputStream as AsyncIterable<T>,
  }
}

/**
 * Stream text from a prompt using AI
 *
 * @example
 * ```ts
 * import { streamText } from 'ai-functions'
 *
 * const { textStream } = streamText({
 *   model: 'gemini',  // → google/gemini-2.5-flash
 *   prompt: 'Explain quantum computing.',
 * })
 *
 * for await (const chunk of textStream) {
 *   process.stdout.write(chunk)
 * }
 * ```
 */
export async function streamText(
  options: GenerateTextOptions
): Promise<ReturnType<typeof sdkStreamText>> {
  const model = await resolveModel(options.model)
  return sdkStreamText({
    ...options,
    model,
  } as Parameters<typeof sdkStreamText>[0])
}
