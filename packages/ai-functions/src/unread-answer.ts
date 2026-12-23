/**
 * The usage of an answer that the package of a provider cannot read, so it throws an error. OpenAI gives such
 * an answer when the model refuses, and Google when it blocks the prompt. The tokens are paid for.
 *
 * @packageDocumentation
 */

import { sentInput, type CacheTokens } from './cache-tokens.js'
import { surchargedAnswer } from './surcharge.js'

interface Usage extends CacheTokens {
  inputTokens: number
  outputTokens: number
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

/** The JSON that a provider sent, from an error of the AI SDK */
export function unreadAnswer(error: unknown): unknown {
  const { name, responseBody } = (error ?? {}) as Record<string, unknown>
  if (name !== 'AI_APICallError' || typeof responseBody !== 'string') return undefined
  try {
    return JSON.parse(responseBody)
  } catch {
    return undefined
  }
}

/** The tokens of the answer in an error of the AI SDK, if it tells them. An error of the server has none. */
export function unreadUsage(error: unknown): Usage | undefined {
  const { statusCode } = (error ?? {}) as { statusCode?: unknown }
  if (typeof statusCode === 'number' && statusCode >= 400) return undefined
  const body = (unreadAnswer(error) ?? {}) as Record<string, unknown>
  const usage = body['usage'] as Record<string, unknown> | undefined
  const google = body['usageMetadata'] as Record<string, unknown> | undefined
  const { inputTokens, ...cache } = sentInput(usage ?? google)
  const output = usage?.['output_tokens'] ?? usage?.['completion_tokens']
  const outputs = [output, google?.['candidatesTokenCount'], google?.['thoughtsTokenCount']]
  const counts = outputs.filter(isCount)
  if (inputTokens === undefined && counts.length === 0) return undefined
  return {
    inputTokens: inputTokens ?? 0,
    ...cache,
    ...surchargedAnswer(body),
    outputTokens: counts.reduce((sum, count) => sum + count, 0),
  }
}
