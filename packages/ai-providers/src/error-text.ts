/** The longest text that `errorText()` gives */
const MAX_LENGTH = 1_000

/**
 * The login of an address. A password that is not encoded can have an `@`, `/` or space in it, so
 * without a port after the colon, all up to the last `@` within 500 characters of the line goes.
 *
 * An address in quotes or `<>` ends at the same quote, if a comma, a bracket or the like follows. If a
 * login has exactly that in it, the rest of the login stays: `"https://me:12",secret@host"` cannot be
 * told from `"https://localhost:80","me@host"`.
 */
const LOGIN = new RegExp(
  [
    // In quotes, also without a login, so that the last form does not look behind the quote
    /(?<=(?<!\\)(\\{0,9})(["'`])[\w+.-]{0,30}:?)\/\/(?:[^\s/"'`<>\\]*@)?(?=[^\s/?#@:"'`<>\\]+(?::\d+)?(?:[/?#][^\s@"'`<>\\]*)?\1\2(?:[\s,;:)\]}]|$))/,
    /(?<=<[\w+.-]{0,30}:?)\/\/(?:[^\s/"'`<>\\]*@)?(?=[^\s/?#@:"'`<>\\]+(?::\d+)?(?:[/?#][^\s@"'`<>\\]*)?>(?:[\s,;:)\]}]|$))/,
    // The address of a repository. Any other path after the colon can be a password.
    /(?<=ssh:)\/\/git@(?=[^\s/:@\\]+:[^\s/@]+\/[^\s@]{1,300}?\.git(?:#[^\s@]{0,100})?(?:\s|$))/,
    /\/\/(?:[^\s/:[]*:(?!\d*(?:[/?#\s]|$))[^\n]{0,500}@|[^\s/]+@)/,
  ]
    .map((form) => form.source)
    .join('|'),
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
