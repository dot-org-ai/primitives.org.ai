/**
 * How many input tokens of an answer have the prices of a cache, for everything here that counts costs.
 *
 * @packageDocumentation
 */

/** Parts of `inputTokens`, for `recordUsage()` */
export interface CacheTokens {
  cachedInputTokens?: number
  cacheWriteInputTokens?: number
}

interface Details {
  noCacheTokens?: unknown
  cacheReadTokens?: unknown
  cacheWriteTokens?: unknown
}

/**
 * The input tokens that the provider read from its cache or wrote to it, from the result or the step of a
 * call of the AI SDK. Empty if the usage does not tell the other tokens apart: `inputTokens` can then be
 * without those of the cache, as with `@ai-sdk/anthropic` 2 when it is used without ai-providers.
 *
 * Use it for each step. With the `totalUsage` of a result it has only the cache of the last step, because
 * `providerMetadata` is that of the last step.
 *
 * @example
 * ```ts
 * for (const step of steps) {
 *   const { inputTokens = 0, outputTokens = 0 } = step.usage
 *   tracker.recordUsage({ inputTokens, outputTokens, model, ...cacheTokens(step) })
 * }
 * ```
 */
export function cacheTokens(answer: { usage?: unknown; providerMetadata?: unknown }): CacheTokens {
  const { usage, providerMetadata } = answer as {
    usage?: { inputTokens?: unknown; inputTokenDetails?: Details } | null
    providerMetadata?: { 'ai-providers'?: { inputTokenDetails?: Details } } | null
  }
  // A model of AI SDK 6 has the details in `inputTokens`
  const { noCache, cacheRead, cacheWrite } = (
    typeof usage?.inputTokens === 'object' ? usage.inputTokens ?? {} : {}
  ) as Record<string, unknown>
  const found = [
    // AI SDK 6 drops what a model of AI SDK 5 says about them, so ai-providers has it here
    providerMetadata?.['ai-providers']?.inputTokenDetails,
    usage?.inputTokenDetails,
    { noCacheTokens: noCache, cacheReadTokens: cacheRead, cacheWriteTokens: cacheWrite },
  ].find((details) => typeof details?.noCacheTokens === 'number')
  const { cacheReadTokens: read, cacheWriteTokens: written } = found ?? {}
  return {
    ...(typeof read === 'number' && { cachedInputTokens: read }),
    ...(typeof written === 'number' && { cacheWriteInputTokens: written }),
  }
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

/** The input tokens in the JSON of a provider: all of them, and those of the cache if there are any */
export interface SentInput extends CacheTokens {
  inputTokens?: number
}

/**
 * Reads the input tokens from the usage that a provider sent. Anthropic and Converse of Bedrock count those
 * of the cache apart, and the others inside.
 */
export function sentInput(usage: object | null | undefined): SentInput {
  const sent = (usage ?? {}) as Record<string, unknown>
  const whole = [sent['prompt_tokens'], sent['promptTokenCount']].find(isCount)
  const input = [sent['input_tokens'], sent['inputTokens']].find(isCount)
  const read = sent['cache_read_input_tokens'] ?? sent['cacheReadInputTokens']
  const written = sent['cache_creation_input_tokens'] ?? sent['cacheWriteInputTokens']
  const details = (sent['input_tokens_details'] ?? sent['prompt_tokens_details']) as
    | { cached_tokens?: unknown }
    | null
    | undefined
  const inside = details?.cached_tokens ?? sent['cachedContentTokenCount']

  const apart = [read, written].filter(isCount)
  if (whole === undefined && input === undefined && apart.length === 0) return {}
  const cached = [read, inside].find(isCount) ?? 0
  const cacheWrite = isCount(written) ? written : 0
  return {
    // LiteLLM sends `prompt_tokens` for Claude with the fields of Anthropic, and it has the cache in it
    inputTokens: whole || apart.reduce((sum, count) => sum + count, input ?? 0),
    ...(cached + cacheWrite > 0 && {
      cachedInputTokens: cached,
      cacheWriteInputTokens: cacheWrite,
    }),
  }
}
