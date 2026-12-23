/**
 * The model that the services run on Workers AI, and its limits. Without `max_tokens` it stops after 256
 * tokens, and it does not say why an answer ended.
 *
 * @see https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/
 * @packageDocumentation
 */

/** The default model. Another one must be in the catalog of Workers AI and give its answer in `response`. */
export const WORKERS_AI_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'

/** The tokens of the prompt and the answer together, as the model pages of Cloudflare say */
const CONTEXT_WINDOWS = new Map([
  [WORKERS_AI_MODEL, 24_000],
  ['@cf/meta/llama-4-scout-17b-16e-instruct', 131_000],
  ['@cf/ibm-granite/granite-4.0-h-micro', 131_000],
])
/** For the limit of the answer, if the window is unknown */
const SAFE_WINDOW = 24_000
const DEFAULT_LIMIT = 256
const LONGEST_ANSWER = 2048

const bytes = (text: string) => new TextEncoder().encode(text).length

/** The variables of a Worker that choose the model. Blank ones do not count. */
export interface WorkersAIVariables {
  /** The text model for `AI`, by default `WORKERS_AI_MODEL` of `@org.ai/types/workers-ai` */
  WORKERS_AI_MODEL?: string
  /** The context window of that model in tokens, if `@org.ai/types/workers-ai` does not know it */
  WORKERS_AI_CONTEXT_WINDOW?: string | number
}

const warned = new Set<string>()

/** The context window in the variables, if it is a number of tokens. Warns once about anything else. */
function givenWindow({ WORKERS_AI_CONTEXT_WINDOW }: WorkersAIVariables): number | undefined {
  const text = String(WORKERS_AI_CONTEXT_WINDOW ?? '').trim()
  if (!text) return undefined
  const given = Number(text)
  if (Number.isSafeInteger(given) && given > 0) return given
  if (!warned.has(text)) {
    warned.add(text)
    console.warn(
      `WORKERS_AI_CONTEXT_WINDOW is ignored, because '${text}' is not a number of tokens such as 64000.`
    )
  }
  return undefined
}

/** The model that the variables choose. `contextWindow` is missing if it is unknown. */
export function workersAIModel(variables: WorkersAIVariables): {
  model: string
  contextWindow?: number
} {
  const model = variables.WORKERS_AI_MODEL?.trim() || WORKERS_AI_MODEL
  const contextWindow = givenWindow(variables) ?? CONTEXT_WINDOWS.get(model)
  return { model, ...(contextWindow !== undefined && { contextWindow }) }
}

/**
 * What to say when a request to the model failed. With `error` it has the text of Workers AI, such as
 * `overloaded`. Leave that out where others can read it: it can have parts of the prompt or details of the
 * account.
 */
export function requestFailed(model: string, error?: unknown): string {
  const reason = error instanceof Error ? error.message : error
  return (
    `no answer from ${model} on Workers AI, ` +
    (model === WORKERS_AI_MODEL
      ? 'the default model. The variable WORKERS_AI_MODEL chooses another one'
      : 'the model that the variable WORKERS_AI_MODEL chooses') +
    (reason === undefined ? '' : `: ${reason}`)
  )
}

/**
 * About how many tokens a text has, rather too many. English has about 4 bytes for each token, but
 * long runs without a space, such as hex and base64, have only about 2.
 */
function estimateTokens(text: string): number {
  const dense = bytes((text.match(/\S{25,}/g) ?? []).join(''))
  return Math.ceil(dense / 2 + (bytes(text) - dense) / 3)
}

/**
 * The `max_tokens` to send with a prompt: up to 2048, and less for a long prompt, so that both fit
 * into the context window. Never less than the 256 of Workers AI.
 */
export function outputLimit(prompt: string, contextWindow = SAFE_WINDOW): number {
  const room = contextWindow - estimateTokens(prompt)
  return Math.max(DEFAULT_LIMIT, Math.min(LONGEST_ANSWER, room))
}

/**
 * Whether the model stopped at the limit and not at the end of its answer. Without `usage` this is
 * an estimate: the text is as long as the limit allows, and does not end like a sentence or a block.
 * A full context window counts only if its size is known.
 */
export function isCutOff(response: unknown, limit: number, contextWindow = Infinity): boolean {
  const { response: answer = response, usage } = (response ?? {}) as {
    response?: unknown
    usage?: { completion_tokens?: number; total_tokens?: number }
  }
  if (usage?.completion_tokens) {
    return usage.completion_tokens >= limit || (usage.total_tokens ?? 0) >= contextWindow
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
