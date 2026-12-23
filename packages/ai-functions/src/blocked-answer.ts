/**
 * Answers that a provider filtered, or that a model refused to give.
 *
 * @packageDocumentation
 */

import { NonRetryableError, RetryableError } from './retry.js'

/**
 * Where the text is no answer, or only a part of one: a filter or a guardrail of the provider blocked it,
 * or Claude refused. The text can be the message of the guardrail. The AI SDK says `content-filter`.
 */
const BLOCKED =
  /^(content[_-]filter(ed)?|guardrail_intervened|refusal|(image_)?(safety|recitation|prohibited_content)|blocklist|spii)$/i

/** Where a model wrote something that the provider cannot read, such as `malformed_model_output` */
const MALFORMED = /^malformed_/i

/** What a provider sent about the end of an answer */
export interface SentEnd {
  reason?: string | undefined
  /** What the model said instead of an answer, if the provider keeps that apart */
  refusal?: string | undefined
  /** A guardrail of Bedrock changed only some values, such as names, so the text is an answer */
  isOnlyMasked?: boolean | undefined
  /** The AI SDK says only `content-filter` for a guardrail of Bedrock */
  isBedrock?: boolean | undefined
}

/** What went wrong, and what there is of the answer */
interface Details {
  text?: string | undefined
  usage?: unknown
  providerMetadata?: unknown
  results?: unknown[] | undefined
  cause?: unknown
}

/**
 * The answer was blocked by a filter or a guardrail of the provider, or the model refused. A new try would
 * most likely give the same, so it is not worth a retry.
 */
export class BlockedAnswerError extends NonRetryableError {
  /**
   * The text that there is: the part before the filter, or the message of the guardrail. For an object, this
   * is the start of its JSON.
   */
  readonly text?: string
  /** What the provider said, such as `content_filter`, `SAFETY`, `guardrail_intervened` or `refusal` */
  readonly reason: string
  /** The tokens of all steps of the call, which are paid for, if the AI SDK told them */
  readonly usage?: unknown
  /** Of the last step only, with the amount that OpenRouter charged, for `reportedCost()` */
  readonly providerMetadata?: unknown
  /** For `.map()`: the results of the other items that have one, in their places */
  readonly results?: unknown[]

  constructor(message: string, options: { reason: string } & Details) {
    super(message)
    this.name = 'BlockedAnswerError'
    this.reason = options.reason
    addDetails(this, options)
  }
}

function addDetails(error: Error, details: Details): void {
  const { text, usage, providerMetadata, results, cause } = details
  const known = Object.entries({ text, usage, providerMetadata, results, cause }).filter(
    ([, value]) => value !== undefined
  )
  Object.assign(error, Object.fromEntries(known))
}

/**
 * The error for an answer that is none, by the reasons for its end that the AI SDK and the provider gave.
 * Nothing if it is an answer.
 */
export function blockedError(
  reasons: Array<string | null | undefined>,
  sent: SentEnd = {},
  details: Details = {}
): Error | undefined {
  if (sent.refusal) {
    const message = `The model refused: ${sent.refusal}`
    return new BlockedAnswerError(message, { reason: 'refusal', ...details })
  }
  const all = [sent.reason, ...reasons].filter((each) => typeof each === 'string')
  const blocked = all.find((each) => BLOCKED.test(each))
  if (blocked !== undefined) {
    // The AI SDK says `content-filter` for all of them
    if (sent.isOnlyMasked && /^(guardrail_intervened|content-filter)$/.test(blocked))
      return undefined
    // Bedrock says the same when a guardrail only masked values
    const who =
      blocked === 'guardrail_intervened' || sent.isBedrock ? ' or changed by a guardrail' : ''
    const message = `The answer was blocked${who} (it stopped with '${blocked}')`
    return new BlockedAnswerError(message, { reason: blocked, ...details })
  }
  const malformed = all.find((each) => MALFORMED.test(each))
  if (malformed === undefined) return undefined
  // The next try can be right
  const error = new RetryableError(
    `The model gave a malformed answer (it stopped with '${malformed}')`
  )
  addDetails(error, details)
  return Object.assign(error, { reason: malformed })
}

/** A part of a message of OpenAI */
interface OutputItem {
  content?: Array<{ type?: unknown; refusal?: unknown }>
}
interface Sent {
  /** Claude */
  stop_reason?: unknown
  delta?: { stop_reason?: unknown }
  /** Bedrock */
  stopReason?: unknown
  messageStop?: { stopReason?: unknown }
  trace?: unknown
  'amazon-bedrock-trace'?: unknown
  metadata?: { trace?: unknown }
  /** Google */
  candidates?: Array<{ finishReason?: unknown }>
  promptFeedback?: { blockReason?: unknown }
  /** OpenAI, chat */
  choices?: Array<{
    finish_reason?: unknown
    message?: { refusal?: unknown }
    delta?: { refusal?: unknown }
  }>
  /** OpenAI, responses. In a stream, the last event has the whole response. */
  response?: Sent
  incomplete_details?: { reason?: unknown }
  output?: OutputItem[]
}

const textOf = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

const firstOf = <T>(list: T[] | undefined): T | undefined =>
  Array.isArray(list) ? list[0] : undefined

/**
 * What the body of a response, or an event of a stream after those in `before`, says about the end. The
 * packages of the providers do not tell all of it.
 */
export function sentEnd(sent: unknown, before: SentEnd = {}): SentEnd {
  if (typeof sent !== 'object' || sent === null) return before
  const body = ((sent as Sent).response ?? sent) as Sent
  const choice = firstOf(body.choices)
  const reason = [
    body.stop_reason,
    body.delta?.stop_reason,
    body.stopReason,
    body.messageStop?.stopReason,
    firstOf(body.candidates)?.finishReason ?? body.promptFeedback?.blockReason,
    choice?.finish_reason,
    body.incomplete_details?.reason,
  ].find((each) => textOf(each) !== undefined)
  const items = Array.isArray(body.output) ? body.output : []
  const parts = items.flatMap((item) => (Array.isArray(item?.content) ? item.content : []))
  const refusals = parts.flatMap((part) => textOf(part?.refusal) ?? []).join('')
  const refusal =
    textOf(refusals) ?? textOf(choice?.message?.refusal) ?? textOf(choice?.delta?.refusal)
  const trace = body.trace ?? body['amazon-bedrock-trace'] ?? body.metadata?.trace
  return {
    reason: textOf(reason) ?? before.reason,
    // In a chat, each event has a piece of it
    refusal:
      choice?.delta && refusal ? (before.refusal ?? '') + refusal : refusal ?? before.refusal,
    isOnlyMasked: trace ? onlyMasks(trace) : before.isOnlyMasked,
  }
}

/**
 * Whether the trace of a guardrail says that it masked values, and did nothing else. The stop reason is the
 * same when it blocks the answer.
 * @see https://docs.aws.amazon.com/bedrock/latest/userguide/guardrails-use-converse-api.html
 */
function onlyMasks(trace: unknown): boolean {
  // Quotes inside of a text have a backslash here, so this finds only fields
  const found = JSON.stringify(trace).matchAll(/"action":"(\w+)"/g)
  const actions = Array.from(found, ([, action]) => action)
  return (
    actions.includes('ANONYMIZED') && actions.every((each) => /^(ANONYMIZED|NONE)$/.test(each!))
  )
}
