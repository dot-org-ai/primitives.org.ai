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

/** The start of an address, up to its login or host. A slash or colon in a query can be encoded. */
const ADDRESS_START = (() => {
  const colon = '(?::|%(?:25)*3a)'
  const slash = '(?:[\\\\/]|%(?:25)*(?:2f|5c))'
  return new RegExp(
    `(?:https?|wss?|ftp)${colon}${slash}+|(?<!\\bfile)${colon}${slash}{2}|(?<![\\w:\\\\/])//`,
    'gi'
  )
})()
/** What ends the login and host of an address, and of an encoded one */
const HOST_END = /[\\/?#\s]/g
const ENCODED_HOST_END = /[\\/?#\s]|%(?:25)*(?:2f|5c|3f|23)/gi
/** The quote or `>` that closes a quoted address. In a password that is not encoded, more text follows. */
const CLOSING = /["'`>](?=[\s,;:)\]}\\]|$)/
const COLON = /:|%(?:25)*3a/i
const AT = /@|%(?:25)*40/gi

/** Where the last `@` of a text ends, or 0 */
function afterLastAt(text: string): number {
  let end = 0
  for (const { index, 0: at } of text.matchAll(AT)) end = index + at.length
  return end
}

/**
 * The text without the logins of the addresses in it. A password with a `/`, `?`, `#` or space that is
 * not encoded looks like the end of the host. If there is no port before it, all up to the last `@` of
 * the line goes, which can be too much.
 *
 * It takes linear time: no two addresses share a part that is searched, and a line is searched once.
 */
function withoutLogins(text: string): string {
  let shown = ''
  let index = 0
  let line = { end: -1, lastAt: 0 }
  for (const { index: start, 0: found } of text.matchAll(ADDRESS_START)) {
    if (start < index) continue
    const from = start + found.length
    const hostEnd = /[\\/]/.test(found) ? HOST_END : ENCODED_HOST_END
    hostEnd.lastIndex = from
    let end = hostEnd.exec(text)?.index ?? text.length
    if (/["'`<][\w+.-]{0,30}$/.test(text.slice(Math.max(0, start - 31), start))) {
      const closing = CLOSING.exec(text.slice(from, end + 1))
      if (closing) end = from + closing.index
    }
    const authority = text.slice(from, end)
    const at = afterLastAt(authority)
    // An `@` at the start, as in the name of a package, has no login before it
    let cut = at > 1 ? from + at : from

    const host = text.slice(cut, end)
    const colon = host.startsWith('[') ? null : COLON.exec(host)
    if (colon) {
      const port = host.slice(colon.index + colon[0].length)
      const isLastWord = end === text.length || /\s/.test(text[end]!)
      if (!(isLastWord ? /^\d*\W*$/ : /^\d+$/).test(port)) {
        if (line.end < from) {
          const newline = text.indexOf('\n', from)
          line = { end: newline < 0 ? text.length : newline, lastAt: 0 }
          line.lastAt = from + afterLastAt(text.slice(from, line.end))
        }
        cut = Math.max(cut, line.lastAt)
      }
    }
    if (cut === from) continue
    shown += text.slice(index, from)
    index = cut
  }
  return shown + text.slice(index)
}

/** Whether a text has this word, and not only as a part of a longer one */
function hasWord(text: string, word: string): boolean {
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
    const around = [text[at - 1], text[at + word.length]]
    if (!around.some((character) => character && /[\w-]/.test(character))) return true
  }
  return false
}

/**
 * What was thrown as a text that is never empty and at most 1,000 characters long: its message, or
 * its `error`, with a short `code` and `status` that it does not have already. The other fields can hold secrets and are left out, and so is the login of
 * an address in the text.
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
  const found = candidates.find((value): value is string => typeof value === 'string' && !!value)
  // Before the text is cut, because a part of a login cannot be recognised
  const text = found && withoutLogins(found)

  const details = (isObject ? ['code', 'status'] : []).flatMap((field) => {
    const value = thrownField(thrown, field)
    const isShort = typeof value === 'string' && value !== '' && value.length <= 50
    if (!isShort && !Number.isFinite(value)) return []
    return hasWord(text ?? '', String(value)) ? [] : [`${field} ${value}`]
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
/** How many characters of each text `printableError()` keeps */
const MAX_PRINTED = 10_000

/** The text for the console: without logins, and then cut, because a part of a login cannot be recognised */
function printableText(text: string): string {
  const shown = withoutLogins(text)
  const left = shown.length - MAX_PRINTED
  return left > 0
    ? `${shown.slice(0, MAX_PRINTED)}… (${left.toLocaleString('en-US')} more characters)`
    : shown
}

/** The stack for the console. It has the message in it, so a long one is cut there: the calls follow it. */
function printableStack(stack: string, message: unknown): string {
  const start =
    typeof message === 'string' && message.length > MAX_PRINTED ? stack.indexOf(message) : -1
  if (start < 0) return printableText(stack)
  const end = start + (message as string).length
  return [stack.slice(0, start), message as string, stack.slice(end)].map(printableText).join('')
}

/**
 * A copy of an error for the console, with only its name, message, stack, code, status, `statusCode`,
 * cause and inner errors. The console prints every field of an error, and an HTTP client puts the
 * request and its headers there. The logins of the addresses in its texts are left out.
 *
 * It has at most 50 errors in all, the nearest ones first, and 10 inner errors of each. The last of
 * the inner errors is a text that says how many are left out. Of each text, the first 10,000 characters
 * are kept.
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
      : typeof thrown === 'string'
      ? printableText(thrown)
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
      const text =
        typeof value !== 'string'
          ? value
          : field === 'stack'
          ? printableStack(value, thrownField(thrown, 'message'))
          : printableText(value)
      set(field, text, !isError || ['code', 'status', 'statusCode'].includes(field))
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

/** What the console may print of anything that was thrown. Undefined stays undefined. */
export function printableThrown(thrown: unknown): unknown {
  if (thrown === undefined) return undefined
  return attempt(() => thrown instanceof Error)
    ? printableError(thrown as Error)
    : thrownMessage(thrown)
}

/** What stands for a value that throws when it is read */
const UNREADABLE = '[a value that cannot be read]'

/** How many levels of objects and lists `printableValue()` looks into */
const MAX_LEVELS = 10
/** How many values in them it looks at, because a log can have a list with a million rows */
const MAX_VALUES = 10_000

/** Whether the console may print an object as it is, once the values in it are printable */
function kindOf(value: object): 'error' | 'list' | 'data' | 'other' | 'unreadable' {
  const kind = attempt(() => {
    if (value instanceof Error) return 'error'
    if (Array.isArray(value)) return 'list'
    const prototype = Object.getPrototypeOf(value) as object | null
    const isData = prototype === null || Object.hasOwn(prototype, 'hasOwnProperty')
    // Fails here for a proxy that hides its fields
    return isData && Reflect.ownKeys(value) ? 'data' : 'other'
  })
  return kind ?? 'unreadable'
}

/**
 * What the console may print of any value in a log: an error, also one inside objects and lists, is
 * there as `printableError()` gives it. A value without an error, and not too deep or large, is
 * returned itself, and nothing is changed in place. It never throws, also not for a proxy that cannot be read.
 *
 * What is more than 10 levels deep is left out, and so is what comes after the first 10,000 values.
 * An error inside anything else, such as a `Map` or an instance of a class, stays whole.
 */
export function printableValue(value: unknown): unknown {
  const isObject = (item: unknown): item is object => typeof item === 'object' && item !== null
  /** Without calling a getter, and with the symbols, which the console prints too */
  const fieldsOf = (item: object): Array<[PropertyKey, PropertyDescriptor]> =>
    Reflect.ownKeys(item).flatMap((key): Array<[PropertyKey, PropertyDescriptor]> => {
      const field = Object.getOwnPropertyDescriptor(item, key)
      return field ? [[key, field]] : []
    })
  // To list the names of the fields of a longer list takes too long
  const isLong = (item: object) => Array.isArray(item) && item.length > MAX_VALUES

  const seen = new Set<object>()
  let looked = 0
  function mustCopy(item: unknown, level: number): boolean {
    if (++looked > MAX_VALUES) return true
    if (!isObject(item) || seen.has(item)) return false
    seen.add(item)
    const kind = kindOf(item)
    if (kind === 'other') return false
    if (kind === 'error' || kind === 'unreadable' || level > MAX_LEVELS || isLong(item)) return true
    return fieldsOf(item).some(([, field]) => mustCopy(field.value, level + 1))
  }

  const copies = new Map<object, unknown>()
  let copied = 0
  function copy(item: unknown, level: number): unknown {
    if (++copied > MAX_VALUES) return '[left out]'
    if (!isObject(item)) return item
    if (copies.has(item)) return copies.get(item)
    const kind = kindOf(item)
    if (kind === 'other') return item
    if (kind === 'error' || kind === 'unreadable') {
      const error = printableError(item as Error)
      const isEmpty = !(error instanceof Error) && Object.keys(error).length === 0
      const result = isEmpty ? UNREADABLE : error
      copies.set(item, result)
      return result
    }
    if (level > MAX_LEVELS) return '[nested too deeply]'
    if (kind === 'list') return copyList(item as unknown[], level)
    const data = Object.create(Object.getPrototypeOf(item) as object | null) as object
    copies.set(item, data)
    copyFields(fieldsOf(item), data, level)
    return data
  }

  function copyList(items: unknown[], level: number): unknown[] {
    const list: unknown[] = []
    copies.set(items, list)
    for (let i = 0; i < items.length; i++) {
      if (copied >= MAX_VALUES) {
        list.push(`${items.length - i} more left out`)
        return list
      }
      list.push(copy(items[i], level + 1))
    }
    // The items are there already
    const isOther = ([key]: [PropertyKey, unknown]) => !Object.hasOwn(list, key)
    copyFields(fieldsOf(items).filter(isOther), list, level)
    return list
  }

  function copyFields(fields: ReturnType<typeof fieldsOf>, target: object, level: number): void {
    for (const [key, field] of fields) {
      if ('value' in field) field.value = copy(field.value, level + 1)
      Object.defineProperty(target, key, field)
    }
  }

  // A proxy can also fail at the second look
  return (
    attempt(() => ({ value: mustCopy(value, 1) ? copy(value, 1) : value }))?.value ??
    (value == null ? value : UNREADABLE)
  )
}

/** The fields of all sources in one object. The later ones win. A getter is read, and may throw. */
export function readFields(
  ...sources: Array<Record<string, unknown> | undefined>
): Record<string, unknown> {
  const fields = sources.flatMap((source = {}) =>
    (attempt(() => Object.keys(source)) ?? []).map((name): [string, unknown] => {
      const read = attempt(() => ({ value: source[name] }))
      return [name, read ? read.value : UNREADABLE]
    })
  )
  return Object.fromEntries(fields)
}

/** The fields of a log entry for the console, read by `readFields()` */
export function printableFields(
  ...sources: Array<Record<string, unknown> | undefined>
): Record<string, unknown> {
  return printableValue(readFields(...sources)) as Record<string, unknown>
}

/** The error itself, or for anything else that was thrown an error with it as its `cause` */
export function thrownError(thrown: unknown, subject?: string): Error {
  return attempt(() => thrown instanceof Error)
    ? (thrown as Error)
    : new Error(thrownMessage(thrown, subject), { cause: thrown })
}
