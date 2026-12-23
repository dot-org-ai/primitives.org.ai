/**
 * Answers that a model could not finish within its limit of output tokens.
 *
 * @packageDocumentation
 */

import { NonRetryableError } from './retry.js'

/** The stop reason of Claude when the prompt and the answer fill its context window */
export const CONTEXT_FULL = 'model_context_window_exceeded'

/** What a cut-off answer means, and what to do about it */
export const cutOffMessage = (limit?: number, reason?: string | null): string =>
  reason === CONTEXT_FULL
    ? 'The answer was cut off: the context window of the model is full. Send a shorter prompt.'
    : `The answer was cut off: the model reached its limit of output tokens${
        limit === undefined ? '' : ` (maxTokens: ${limit})`
      }. Allow more, and note that the thinking of a model counts too.`

/**
 * The model stopped before the end of the answer, at its limit of output tokens or because its
 * context window is full. A new try would give the same, so it is not worth a retry.
 */
export class OutputLimitError extends NonRetryableError {
  /** The part of the text that there is. For an object, this is the start of its JSON. */
  readonly text?: string
  /** `length`, or `model_context_window_exceeded` when the prompt left no room */
  readonly reason: string
  /** For `.map()`: the results of the other items that have one, in their places */
  readonly results?: unknown[]
  /** The tokens of the answer, which is paid for, if the AI SDK told them */
  readonly usage?: unknown
  /** With the amount that OpenRouter charged, for `reportedCost()`. Only `generateObject()` has it. */
  readonly providerMetadata?: unknown

  constructor(
    options: {
      text?: string | undefined
      maxTokens?: number | undefined
      reason?: string | undefined
      results?: unknown[]
      usage?: unknown
    } = {}
  ) {
    super(cutOffMessage(options.maxTokens, options.reason))
    this.name = 'OutputLimitError'
    this.reason = options.reason ?? 'length'
    if (options.text !== undefined) this.text = options.text
    if (options.results !== undefined) this.results = options.results
    if (options.usage !== undefined) this.usage = options.usage
  }
}

/** Why the AI SDK says that an answer ended */
export interface End {
  finishReason?: string | undefined
  /** What the provider said, if its package tells */
  rawFinishReason?: string | undefined
  response?: { body?: unknown }
  /** The tokens of all steps */
  totalUsage?: unknown
}

/**
 * Why an answer of the AI SDK was cut off: `length`, or `model_context_window_exceeded` when the
 * prompt left no room. Nothing if it is complete.
 */
export function cutOffReason({ finishReason, rawFinishReason, response }: End): string | undefined {
  if (finishReason === 'length') return finishReason
  // Older packages of a provider give no raw reason, but the answer has it
  const body = response?.body as { stop_reason?: unknown } | undefined
  return [rawFinishReason, body?.stop_reason].includes(CONTEXT_FULL) ? CONTEXT_FULL : undefined
}

/** The text of an answer, for a function that returns nothing else. Throws if it was cut off. */
export function completeText(result: { text: string } & End, maxTokens?: number): string {
  const reason = cutOffReason(result)
  if (reason) {
    throw new OutputLimitError({ text: result.text, maxTokens, reason, usage: result.totalUsage })
  }
  return result.text
}

/** Why a stream ended, and its tokens. Nothing if it failed or was cancelled. */
export async function streamEnd(result: {
  finishReason?: PromiseLike<string>
  rawFinishReason?: PromiseLike<string | undefined>
  totalUsage?: PromiseLike<unknown>
}): Promise<End> {
  try {
    const [finishReason, rawFinishReason, totalUsage] = await Promise.all([
      result.finishReason,
      result.rawFinishReason,
      result.totalUsage,
    ])
    return { finishReason, rawFinishReason, totalUsage }
  } catch {
    return {}
  }
}
