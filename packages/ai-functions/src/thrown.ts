/**
 * What was thrown, for a model or a log. Anything can be thrown, and an object of an HTTP client often
 * has the headers of its request, so nothing here serializes one.
 *
 * @packageDocumentation
 */

/** The longest text that `thrownMessage()` gives */
const MAX_LENGTH = 1_000

/** A field of something that was thrown, which may have a getter that throws itself */
function thrownField(thrown: unknown, field: string): unknown {
  try {
    return (thrown as Record<string, unknown> | null | undefined)?.[field]
  } catch {
    return undefined
  }
}

/**
 * What was thrown as a text that is never empty and at most 1,000 characters long: its message, or
 * its `error`, with a short `code` and `status`. The other fields can hold secrets and are left out.
 *
 * @param thrown - Anything that was thrown
 * @param subject - What failed, for a thrown value without a text
 */
export function thrownMessage(thrown: unknown, subject = 'The tool'): string {
  const isObject = typeof thrown === 'object' || typeof thrown === 'function'
  const inner = thrownField(thrown, 'error')
  const candidates = isObject
    ? [thrownField(thrown, 'message'), inner, thrownField(inner, 'message')]
    : [String(thrown ?? '')]
  const text = candidates.find((value): value is string => typeof value === 'string' && !!value)

  const details = (isObject ? ['code', 'status'] : []).flatMap((field) => {
    const value = thrownField(thrown, field)
    const isShort = typeof value === 'string' && value !== '' && value.length <= 50
    return isShort || Number.isFinite(value) ? [`${field} ${value}`] : []
  })
  if (details.length === 0) {
    return (text ?? `${subject} failed without a message`).slice(0, MAX_LENGTH)
  }
  const suffix = ` (${details.join(', ')})`
  return (text ?? `${subject} failed`).slice(0, MAX_LENGTH - suffix.length) + suffix
}

/** The error itself, or for anything else that was thrown an error with it as its `cause` */
export function thrownError(thrown: unknown, subject: string): Error {
  return thrown instanceof Error
    ? thrown
    : new Error(thrownMessage(thrown, subject), { cause: thrown })
}
