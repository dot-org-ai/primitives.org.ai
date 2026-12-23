/**
 * How many input tokens of an answer have the prices of a cache, for everything here that counts costs.
 *
 * @packageDocumentation
 */

import {
  surchargedResult,
  surchargedUsage,
  type AskedRequest,
  type Surcharged,
} from './surcharge.js'

/** Parts of `inputTokens`, for `recordUsage()`, and what makes the price of the answer higher */
export interface CacheTokens extends Surcharged {
  /** All tokens of the prompt, from `cacheTokens()` if `inputTokens` of the usage is without those of the cache */
  inputTokens?: number
  cachedInputTokens?: number
  cacheWriteInputTokens?: number
  /** Those of `cacheWriteInputTokens` that stay in the cache for an hour */
  cacheWrite1hInputTokens?: number
}

interface Details {
  noCacheTokens?: unknown
  cacheReadTokens?: unknown
  cacheWriteTokens?: unknown
  cacheWrite1hTokens?: unknown
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

/**
 * Those written for an hour, from the JSON of Anthropic or of Converse of Bedrock. The packages of the AI SDK
 * have only the sum.
 *
 * @see https://platform.claude.com/docs/en/build-with-claude/prompt-caching#1-hour-cache-duration
 * @see https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_CacheDetail.html
 */
function writtenForHour(sent: unknown): Pick<CacheTokens, 'cacheWrite1hInputTokens'> {
  const { cache_creation: split, cacheDetails } = (sent ?? {}) as {
    cache_creation?: { ephemeral_1h_input_tokens?: unknown } | null
    cacheDetails?: Array<{ ttl?: unknown; inputTokens?: unknown }> | null
  }
  const ofBedrock = Array.isArray(cacheDetails) ? cacheDetails : []
  const count =
    split?.ephemeral_1h_input_tokens ?? ofBedrock.find(({ ttl }) => ttl === '1h')?.inputTokens
  return isCount(count) && count > 0 ? { cacheWrite1hInputTokens: count } : {}
}

/**
 * The input tokens that the provider read from its cache or wrote to it, from the result or the step of a
 * call of the AI SDK. Empty if the usage does not tell the other tokens apart: `inputTokens` can then be
 * without those of the cache. For `@ai-sdk/anthropic` 2 and `@ai-sdk/amazon-bedrock` 3 it is, so the result has the
 * right `inputTokens` too. Put it after the `inputTokens` of the usage, as in the example.
 *
 * It also has the faster tier or the region for which the provider charged more, if the answer tells it.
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
export function cacheTokens(
  answer: { usage?: unknown; providerMetadata?: unknown },
  /** @internal The request, for a tier that the answer does not tell */
  request?: AskedRequest
): CacheTokens {
  return { ...parts(answer), ...surchargedResult(answer, request) }
}

function parts(answer: { usage?: unknown; providerMetadata?: unknown }): CacheTokens {
  const { usage, providerMetadata } = answer as {
    usage?: { inputTokens?: unknown; inputTokenDetails?: Details; raw?: unknown } | null
    providerMetadata?: {
      'ai-providers'?: { inputTokenDetails?: Details }
      anthropic?: { usage?: unknown }
      bedrock?: { usage?: unknown }
    } | null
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
  if (!found) return leftOut(usage, providerMetadata)
  const { cacheReadTokens: read, cacheWriteTokens: written, cacheWrite1hTokens: forHour } = found
  return {
    ...(typeof read === 'number' && { cachedInputTokens: read }),
    ...(typeof written === 'number' && { cacheWriteInputTokens: written }),
    ...writtenForHour(usage?.raw),
    ...writtenForHour(providerMetadata?.anthropic?.usage),
    ...(isCount(forHour) && { cacheWrite1hInputTokens: forHour }),
  }
}

/** For the packages that leave the tokens of the cache out of `inputTokens`. Nothing for any other. */
function leftOut(
  given: object | null | undefined,
  metadata: { anthropic?: { usage?: unknown }; bedrock?: { usage?: unknown } } | null | undefined
): CacheTokens {
  const usage = (given ?? {}) as { inputTokens?: unknown; cachedInputTokens?: unknown }
  const counts = (
    typeof usage.inputTokens === 'object' ? usage.inputTokens ?? {} : { total: usage.inputTokens }
  ) as { total?: unknown; cacheRead?: unknown }
  const { total, cacheRead = usage.cachedInputTokens } = counts
  const { inputTokens: whole = 0, ...parts } = sentInput(
    metadata?.anthropic?.usage as object | undefined
  )
  const bedrock = metadata?.bedrock?.usage as { cacheWriteInputTokens?: unknown } | undefined
  if (!isCount(total)) return {}
  // The same number means that somebody has added them already
  if (total === whole) return parts
  const read = isCount(cacheRead) ? cacheRead : parts.cachedInputTokens ?? 0
  const written = [parts.cacheWriteInputTokens, bedrock?.cacheWriteInputTokens].find(isCount)
  // Without a number of those written, only a cache that is larger than the prompt shows that it is left out
  if (read + (written ?? 0) === 0 || (written === undefined && read <= total)) return {}
  return {
    ...parts,
    // In a stream, version 2.0.54 of the package for Anthropic leaves out more than the cache
    inputTokens: Math.max(total + read + (written ?? 0), whole),
    cachedInputTokens: read,
    cacheWriteInputTokens: written ?? 0,
  }
}

/** The input tokens in the JSON of a provider: all of them, and those of the cache if there are any */
export type SentInput = CacheTokens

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
    | { cached_tokens?: unknown; cache_write_tokens?: unknown }
    | null
    | undefined
  const inside = details?.cached_tokens ?? sent['cachedContentTokenCount']

  const apart = [read, written].filter(isCount)
  if (whole === undefined && input === undefined && apart.length === 0) return {}
  const cached = [read, inside].find(isCount) ?? 0
  const cacheWrite = [written, details?.cache_write_tokens].find(isCount) ?? 0
  return {
    // LiteLLM sends `prompt_tokens` for Claude with the fields of Anthropic, and it has the cache in it
    inputTokens: whole || apart.reduce((sum, count) => sum + count, input ?? 0),
    ...(cached + cacheWrite > 0 && {
      cachedInputTokens: cached,
      cacheWriteInputTokens: cacheWrite,
    }),
    ...writtenForHour(sent),
    ...surchargedUsage(sent),
  }
}
