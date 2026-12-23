/**
 * Answers that a model could not finish within its limit of output tokens.
 *
 * @packageDocumentation
 */

import { NonRetryableError } from './retry.js'

/** What a cut-off answer means, and what to do about it */
export const cutOffMessage = (limit?: number): string =>
  `The answer was cut off: the model reached its limit of output tokens${
    limit === undefined ? '' : ` (maxTokens: ${limit})`
  }. Allow more, and note that the thinking of a model counts too.`

/**
 * The model reached its limit of output tokens before the end of the answer. A new try with the
 * same limit would give the same, so it counts as an error that is not worth a retry.
 */
export class OutputLimitError extends NonRetryableError {
  /** The part of the text that there is, where the call has a text */
  readonly text?: string

  constructor(options: { text?: string; maxTokens?: number | undefined } = {}) {
    super(cutOffMessage(options.maxTokens))
    this.name = 'OutputLimitError'
    if (options.text !== undefined) this.text = options.text
  }
}

/** The text of an answer, for a function that returns nothing else. Throws if it was cut off. */
export function completeText(
  { text, finishReason }: { text: string; finishReason?: string | undefined },
  maxTokens?: number
): string {
  if (finishReason === 'length') throw new OutputLimitError({ text, maxTokens })
  return text
}

/** Why a stream ended, or nothing if it failed or was cancelled */
export async function streamEnd(finishReason?: PromiseLike<string>): Promise<string | undefined> {
  try {
    return await finishReason
  } catch {
    return undefined
  }
}
