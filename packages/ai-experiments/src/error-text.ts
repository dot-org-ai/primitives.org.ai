/** The longest text that `errorText()` gives */
const MAX_LENGTH = 1_000

/**
 * What the console may print of an error: its name and message, without the logins of addresses in
 * it. The console prints every field of an error, and an HTTP client puts the request there.
 *
 * @internal
 */
export function errorText(error: unknown): string {
  const read = (field: string): string => {
    try {
      const value = (error as Record<string, unknown>)[field]
      return typeof value === 'string' ? value : ''
    } catch {
      return ''
    }
  }
  const isObject = (typeof error === 'object' && error !== null) || typeof error === 'function'
  const text = isObject
    ? [read('name'), read('message')].filter(Boolean).join(': ') || 'an error without a message'
    : String(error)
  return text.replace(/\/\/[^\s/@]*@/g, '//').slice(0, MAX_LENGTH)
}
