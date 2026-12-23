/**
 * The usage of an answer that the package of a provider cannot read, so it throws an error. OpenAI gives such
 * an answer when the model refuses, and Google when it blocks the prompt. The tokens are paid for.
 *
 * @packageDocumentation
 */

interface Usage {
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
  const input = usage?.['input_tokens'] ?? usage?.['prompt_tokens'] ?? google?.['promptTokenCount']
  const output = usage?.['output_tokens'] ?? usage?.['completion_tokens']
  const outputs = [output, google?.['candidatesTokenCount'], google?.['thoughtsTokenCount']]
  const counts = outputs.filter(isCount)
  // Anthropic leaves them out of `input_tokens`
  const cached = [usage?.['cache_read_input_tokens'], usage?.['cache_creation_input_tokens']]
  if (!isCount(input) && counts.length === 0) return undefined
  return {
    inputTokens: [input, ...cached].filter(isCount).reduce((sum, count) => sum + count, 0),
    outputTokens: counts.reduce((sum, count) => sum + count, 0),
  }
}
