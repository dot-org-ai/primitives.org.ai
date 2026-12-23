/**
 * The model that the services run on Workers AI, and its limits. Without `max_tokens` it stops after 256
 * tokens, and it does not say why an answer ended.
 *
 * @see https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/
 * @packageDocumentation
 */

/**
 * The default model. Another one must be in the catalog of Workers AI, give its answer in `response`, and
 * have a context window of at least 24,000 tokens.
 */
export const WORKERS_AI_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'

/** The prompt and the answer together, as the model page of Cloudflare says */
const CONTEXT_WINDOW = 24_000
const DEFAULT_LIMIT = 256
const LONGEST_ANSWER = 2048

const bytes = (text: string) => new TextEncoder().encode(text).length

/**
 * The `max_tokens` to send with a prompt: up to 2048, and less for a long prompt, so that both fit
 * into the context window. Never less than the 256 of Workers AI.
 */
export function outputLimit(prompt: string): number {
  // English has about 4 bytes for each token, but hex and base64 have only about 2
  const room = CONTEXT_WINDOW - Math.ceil(bytes(prompt) / 2)
  return Math.max(DEFAULT_LIMIT, Math.min(LONGEST_ANSWER, room))
}

/**
 * Whether the model stopped at the limit and not at the end of its answer. Without `usage` this is
 * an estimate: the text is as long as the limit allows, and does not end like a sentence or a block.
 */
export function isCutOff(response: unknown, limit: number): boolean {
  const { response: answer = response, usage } = (response ?? {}) as {
    response?: unknown
    usage?: { completion_tokens?: number; total_tokens?: number }
  }
  if (usage?.completion_tokens) {
    return usage.completion_tokens >= limit || (usage.total_tokens ?? 0) >= CONTEXT_WINDOW
  }
  if (typeof answer !== 'string') return false
  return bytes(answer) >= limit * 3 && !/[.!?…。！？:;)\]}>"'”’»`*|]\s*$/.test(answer)
}

/** The text of an answer, or `''` if there is none. An answer that is already parsed becomes JSON again. */
export function answerText(response: unknown): string {
  const answer =
    typeof response === 'string'
      ? response
      : (response as { response?: unknown } | null | undefined)?.response
  if (typeof answer === 'string') return answer
  return typeof answer === 'object' && answer !== null ? JSON.stringify(answer) : ''
}
