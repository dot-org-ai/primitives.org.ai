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
  /** The tokens of all steps of the call, which are paid for, if the AI SDK told them */
  readonly usage?: unknown
  /** For `.map()`: the results of the other items that have one, in their places */
  readonly results?: unknown[]
  /**
   * With the amount that OpenRouter charged, for `reportedCost()`. Only `generateObject()` has it. It is
   * of the last step only, but `usage` is of all steps.
   */
  readonly providerMetadata?: unknown

  constructor(
    options: {
      text?: string | undefined
      maxTokens?: number | undefined
      reason?: string | undefined
      results?: unknown[]
      usage?: unknown
      cause?: unknown
    } = {}
  ) {
    super(cutOffMessage(options.maxTokens, options.reason))
    this.name = 'OutputLimitError'
    this.reason = options.reason ?? 'length'
    if (options.text !== undefined) this.text = options.text
    if (options.results !== undefined) this.results = options.results
    if (options.usage !== undefined) this.usage = options.usage
    if (options.cause !== undefined) this.cause = options.cause
  }
}

/** Why the AI SDK says that an answer ended */
export interface End {
  finishReason?: string | undefined
  /** What the provider said, if its package tells */
  rawFinishReason?: string | undefined
  response?: { body?: unknown }
  /** The tokens of the last step */
  usage?: unknown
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
    throw new OutputLimitError({
      text: result.text,
      maxTokens,
      reason,
      usage: result.totalUsage ?? result.usage,
    })
  }
  return result.text
}

/**
 * What to throw for an error of the AI SDK. Newer versions parse an object also when its JSON was cut
 * off, and say only that they could not. `end` is the end of the last answer, if the SDK told it before.
 */
export function limitErrorOf(error: unknown, end: End | undefined, maxTokens?: number): unknown {
  // By its name, because an application can have more than one copy of the SDK
  if (!(error instanceof Error) || error.name !== 'AI_NoObjectGeneratedError') return error
  const from = error as Error & End & { text?: string }
  const reason = (end && cutOffReason(end)) ?? cutOffReason(from)
  if (!reason) return error
  return new OutputLimitError({
    text: from.text,
    maxTokens,
    reason,
    usage: end?.totalUsage ?? from.usage,
    cause: error,
  })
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
