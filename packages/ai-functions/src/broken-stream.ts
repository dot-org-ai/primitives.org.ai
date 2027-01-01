/**
 * Streams that break off before the end of the answer.
 *
 * @packageDocumentation
 */

import type { LanguageModel } from 'ai'
import { sentEnd, type SentEnd } from './blocked-answer.js'

/** A field of an unknown value. A getter that throws counts as no field. */
function fieldOf(value: unknown, key: string): unknown {
  try {
    return (value as Record<string, unknown> | null | undefined)?.[key]
  } catch {
    return undefined
  }
}

/** Providers send errors as plain objects too: `{ type, message }`, `{ type, error: { message } }` or `{ error }` */
function messageOf(cause: unknown): string {
  const candidates = [
    fieldOf(cause, 'message'),
    fieldOf(fieldOf(cause, 'error'), 'message'),
    fieldOf(cause, 'error'),
    fieldOf(cause, 'type'),
  ]
  const text = candidates.find((each) => typeof each === 'string' && each !== '')
  if (text !== undefined) return text as string
  return cause && typeof cause !== 'object' ? String(cause) : 'unknown reason'
}

/** A stream broke off before the end of the answer, for example because the connection was lost */
export class BrokenStreamError extends Error {
  /** The part of the text that there is. For an object, this is the start of its JSON. */
  readonly text: string
  /** The HTTP status that the provider answered with, if there is one */
  readonly status?: number

  constructor(cause: unknown, text: string) {
    super(`The stream broke off: ${messageOf(cause)}`, { cause })
    this.name = 'BrokenStreamError'
    this.text = text
    const statusCode = fieldOf(cause, 'statusCode') ?? fieldOf(cause, 'status')
    if (typeof statusCode === 'number') this.status = statusCode
  }
}

type StreamPart = {
  type: string
  text?: string
  error?: unknown
  reason?: string
  /** What the provider sent, of a part of the type `raw` */
  rawValue?: unknown
  /** Only a text up to version 2 of the models */
  finishReason?: string | { unified?: string; raw?: string | undefined }
}

interface Model {
  doStream(options: {
    abortSignal?: AbortSignal
    includeRawChunks?: boolean
  }): PromiseLike<{ stream: ReadableStream<StreamPart> }>
}

/** Whether the finish part has no reason of the provider */
const isWithoutReason = ({ finishReason }: StreamPart): boolean =>
  typeof finishReason === 'object'
    ? finishReason.unified === 'other' && finishReason.raw === undefined
    : finishReason === 'unknown'

/**
 * Whether what a provider sent is a part of an answer or its end. Nothing if it is neither, or in a form
 * that this does not know.
 */
function kindOf(sent: unknown): 'part' | 'end' | undefined {
  const { type, choices, usage, candidates, promptFeedback, ...rest } = (sent ?? {}) as {
    type?: unknown
    choices?: Array<{ finish_reason?: unknown }>
    usage?: unknown
    candidates?: Array<{ finishReason?: unknown }>
    promptFeedback?: unknown
  }
  // OpenAI, responses
  // https://platform.openai.com/docs/api-reference/responses-streaming
  if (typeof type === 'string' && type.startsWith('response.')) {
    return /^response\.(completed|incomplete|failed)$/.test(type) ? 'end' : 'part'
  }
  // OpenAI, chat: the usage comes last
  // https://platform.openai.com/docs/api-reference/chat-streaming
  if (Array.isArray(choices)) {
    return usage || choices.some((choice) => choice?.finish_reason) ? 'end' : 'part'
  }
  // Google: without a reason, the model has not stopped. A blocked prompt has no candidate.
  // https://ai.google.dev/api/generate-content#candidate
  if (promptFeedback) return 'end'
  if (Array.isArray(candidates)) {
    return candidates.some((candidate) => candidate?.finishReason) ? 'end' : 'part'
  }
  // Bedrock
  // https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_ConverseStreamOutput.html
  if ('messageStop' in rest) return 'end'
  return 'messageStart' in rest || 'contentBlockDelta' in rest ? 'part' : undefined
}

/**
 * The model, whose streams have an error if they close before the model said that it is done. The AI SDK
 * takes such a part as a whole answer. If the model said so without a reason, that is no error.
 *
 * The packages for OpenAI, Google and Bedrock say so in any case. For them, what the provider sent counts.
 *
 * @param end - Gets what the provider sent about the end of the last answer
 */
export function requireFinish(model: LanguageModel, end: { sent?: SentEnd } = {}): LanguageModel {
  if (typeof model === 'string') return model
  const target = model as unknown as Model
  const doStream: Model['doStream'] = async (options) => {
    const result = await target.doStream({ ...options, includeRawChunks: true })
    const reader = result.stream.getReader()
    delete end.sent
    let hasEnd = false
    /** What the provider sent until now, if we know its form */
    let sent: 'part' | 'end' | undefined
    const isBroken = (part: StreamPart) =>
      part.type === 'finish' && sent === 'part' && isWithoutReason(part)
    const stream = new ReadableStream<StreamPart>(
      {
        async pull(controller) {
          for (;;) {
            const { done, value } = await reader.read()
            if (!done) {
              if (value.type === 'raw') {
                end.sent = sentEnd(value.rawValue, end.sent)
                if (sent !== 'end') sent = kindOf(value.rawValue) ?? sent
                if (!options.includeRawChunks) continue
              }
              if (isBroken(value) && !options.abortSignal?.aborted) continue
              if (value.type === 'finish' || value.type === 'error') hasEnd = true
              controller.enqueue(value)
              return
            }
            if (!hasEnd && !options.abortSignal?.aborted) {
              const error = new Error('The connection was closed before the end of the answer')
              controller.enqueue({ type: 'error', error })
            }
            controller.close()
            return
          }
        },
        cancel: (reason) => reader.cancel(reason),
      },
      { highWaterMark: 0 }
    )
    return { ...result, stream }
  }
  return new Proxy(model, {
    get: (object, key) => (key === 'doStream' ? doStream : Reflect.get(object, key, object)),
  })
}

/**
 * The text of a stream of the AI SDK, which ends without an error when it breaks off. This one ends
 * with a {@link BrokenStreamError}, except when the caller aborted it.
 *
 * @param check - Gets the whole text at the end, and throws if that is no answer
 */
export function textOrError(
  parts: ReadableStream<unknown>,
  signal?: AbortSignal,
  check?: (text: string) => Promise<unknown>
): ReadableStream<string> {
  const reader = (parts as ReadableStream<StreamPart>).getReader()
  let text = ''
  let failure: { cause: unknown } | undefined
  return new ReadableStream<string>(
    {
      async pull(controller) {
        try {
          for (;;) {
            const { done, value } = await reader.read()
            if (done) {
              if (failure && !signal?.aborted) throw failure.cause
              break
            }
            if (value.type === 'text-delta') {
              text += value.text
              controller.enqueue(value.text ?? '')
              return
            }
            if (value.type === 'error') failure ??= { cause: value.error }
            // Not by the caller, so a time limit
            if (value.type === 'abort') failure ??= { cause: value.reason }
          }
        } catch (error) {
          controller.error(signal?.aborted ? error : new BrokenStreamError(error, text))
          return
        }
        try {
          await check?.(text)
          controller.close()
        } catch (error) {
          controller.error(error)
        }
      },
      cancel: (reason) => reader.cancel(reason),
    },
    { highWaterMark: 0 }
  )
}
