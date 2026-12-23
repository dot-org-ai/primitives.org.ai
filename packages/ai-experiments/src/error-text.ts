/** The longest text that `errorText()` gives */
const MAX_LENGTH = 1_000

/**
 * The login of an address. If the address is in quotes or `<>`, it ends there. A password that is not
 * encoded can have an `@`, `/` or space in it, so otherwise, without a port after the colon, all up to
 * the last `@` within 500 characters of the line goes.
 */
const LOGIN = new RegExp(
  // In quotes, also without a login, so that the other forms do not look behind the quote
  /(?<=["'`<][\w+.-]{0,30}:?)\/\/(?:[^\s/"'`<>]*@)?(?=[^\s/?#@:"'`<>]+(?::\d+)?\\?(?:[/?#][^\s@"'`<>]*)?["'`>](?:[\s,;:)\]}\\]|$))/
    .source +
    // The usual form of an address for git has a path after the colon
    /|(?<=ssh:)\/\/git@(?=[^\s/:@]+:)/.source +
    /|\/\/(?:[^\s/:[]*:(?!\d*(?:[/?#\s]|$))[^\n]{0,500}@|[^\s/]+@)/.source,
  'g'
)

/**
 * What the console may print of an error: its name and message, with the code and message of its
 * cause, and without the logins of addresses. The console prints every field of an error, and an HTTP
 * client puts the request there.
 *
 * @internal
 */
export function errorText(error: unknown): string {
  const isObject = (value: unknown) =>
    (typeof value === 'object' && value !== null) || typeof value === 'function'
  const read = (value: unknown, field: string): unknown => {
    try {
      return (value as Record<string, unknown>)[field]
    } catch {
      return undefined
    }
  }
  /** These fields that have a text. Each is cleaned alone, before a part of a login is cut off. */
  const texts = (value: unknown, fields: string[]): string =>
    fields
      .map((field) => read(value, field))
      .filter((text): text is string => typeof text === 'string' && text !== '')
      .map((text) => text.replace(LOGIN, '//'))
      .join(': ')

  if (!isObject(error)) return String(error).replace(LOGIN, '//').slice(0, MAX_LENGTH)
  const text = texts(error, ['name', 'message']) || 'an error without a message'
  const cause = read(error, 'cause')
  const causeText = isObject(cause)
    ? texts(cause, ['code', 'message'])
    : texts({ cause }, ['cause'])
  return (causeText ? `${text} (cause: ${causeText})` : text).slice(0, MAX_LENGTH)
}
