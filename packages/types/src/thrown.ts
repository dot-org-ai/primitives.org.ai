/**
 * What was thrown, for a model or a log. Anything can be thrown, and an object of an HTTP client often
 * has the headers of its request, so nothing here serializes one.
 *
 * @packageDocumentation
 */

/** The longest text that `thrownMessage()` gives */
const MAX_LENGTH = 1_000

/** What `read` gives, or undefined if it throws, as a getter or a proxy can */
function attempt<T>(read: () => T): T | undefined {
  try {
    return read()
  } catch {
    return undefined
  }
}

const thrownField = (thrown: unknown, field: string): unknown =>
  attempt(() => (thrown as Record<string, unknown> | null | undefined)?.[field])

/**
 * What was thrown as a text that is never empty and at most 1,000 characters long: its message, or
 * its `error`, with a short `code` and `status`. The other fields can hold secrets and are left out.
 *
 * @param thrown - Anything that was thrown
 * @param subject - What failed, for a thrown value without a text
 */
export function thrownMessage(thrown: unknown, subject = 'The call'): string {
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

/** How deep `printableError()` follows the causes and inner errors of an error */
const MAX_DEPTH = 5
/** How many inner errors of one error `printableError()` keeps */
const MAX_ERRORS = 10
/** How many errors `printableError()` keeps in all, because one can contain itself many times */
const MAX_COPIES = 50

/**
 * A copy of an error for the console, with only its name, message, stack, code, status, `statusCode`,
 * cause and inner errors. The console prints every field of an error, and an HTTP client puts the
 * request and its headers there.
 *
 * It has at most 50 errors in all, the nearest ones first, and 10 inner errors of each. The last of
 * the inner errors is a text that says how many are left out.
 */
export function printableError(error: Error): Error {
  const copies: Array<{ thrown: object; copy: object; depth: number }> = []

  /** Starts a copy, which is filled in later. Undefined if there is no room for it. */
  function start(thrown: object, depth: number): object | undefined {
    if (depth > MAX_DEPTH || copies.length >= MAX_COPIES) return undefined
    const copy = attempt(() => thrown instanceof Error) ? new Error() : {}
    copies.push({ thrown, copy, depth })
    return copy
  }

  /** What the console may print of a cause or an inner error, which can be anything */
  const printable = (thrown: unknown, depth: number): unknown =>
    typeof thrown === 'function'
      ? undefined
      : typeof thrown === 'object' && thrown !== null
      ? start(thrown, depth)
      : thrown ?? undefined

  function innerErrors(errors: unknown[], depth: number): unknown[] {
    const total = attempt(() => errors.length) ?? 0
    const kept = Array.from({ length: Math.min(total, MAX_ERRORS) }, (_, i) =>
      printable(
        attempt(() => errors[i]),
        depth
      )
    ).filter((inner) => inner !== undefined)
    const left = total - kept.length
    return left > 0 ? [...kept, `${left} more error${left === 1 ? '' : 's'} left out`] : kept
  }

  const result = start(error, 0) as Error
  // Grows while it runs, so that the nearest errors come first
  for (const { thrown, copy, depth } of copies) {
    const isError = copy instanceof Error
    const set = (field: string, value: unknown, enumerable: boolean) =>
      Object.defineProperty(copy, field, { value, enumerable, configurable: true, writable: true })
    // As in any error, these do not show up as fields of their own
    if (isError) set('stack', undefined, false)
    for (const field of ['name', 'message', 'stack', 'code', 'status', 'statusCode']) {
      const value = thrownField(thrown, field)
      if (typeof value !== 'string' && typeof value !== 'number') continue
      set(field, value, !isError || ['code', 'status', 'statusCode'].includes(field))
    }
    const cause = printable(thrownField(thrown, 'cause'), depth + 1)
    if (cause !== undefined) set('cause', cause, !isError)
    const errors = thrownField(thrown, 'errors')
    if (attempt(() => Array.isArray(errors))) {
      set('errors', innerErrors(errors as unknown[], depth + 1), !isError)
    }
  }
  return result
}
