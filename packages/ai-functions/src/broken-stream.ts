/**
 * Streams that break off before the end of the answer.
 *
 * @packageDocumentation
 */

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

type StreamPart = { type: string; text?: string; error?: unknown; reason?: string }

/**
 * The text of a stream of the AI SDK, which ends without an error when it breaks off. This one ends
 * with a {@link BrokenStreamError}, except when the caller aborted it.
 */
export function textOrError(
  parts: ReadableStream<unknown>,
  signal?: AbortSignal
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
              controller.close()
              return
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
        }
      },
      cancel: (reason) => reader.cancel(reason),
    },
    { highWaterMark: 0 }
  )
}
