/**
 * Limits for `@cf/meta/llama-3.1-8b-instruct` on Workers AI. Without `max_tokens` it stops after 256
 * tokens, and it does not say why an answer ended.
 *
 * @packageDocumentation
 */

/** The prompt and the answer together, as the model page of Cloudflare says */
const CONTEXT_WINDOW = 7968
const DEFAULT_LIMIT = 256
const LONGEST_ANSWER = 2048

const bytes = (text: string) => new TextEncoder().encode(text).length

/**
 * The `max_tokens` to send with a prompt: up to 2048, and less for a long prompt, so that both fit
 * into the context window. Never less than the 256 of Workers AI.
 */
export function outputLimit(prompt: string): number {
  // English has about 4 bytes for each token. 3 leaves room for text with more tokens.
  const room = CONTEXT_WINDOW - Math.ceil(bytes(prompt) / 3)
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
  return bytes(answer) >= limit * 3 && !/[.!?…。！？:;)\]}>"'”’»`*]\s*$/.test(answer)
}
