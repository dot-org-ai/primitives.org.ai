/** Whether an option asks for something. An offset of 0, an empty list and an empty object do not. */
function isGiven(name: string, value: unknown): boolean {
  if (value == null || (name === 'offset' && value === 0)) return false
  const isPlain = Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype
  return !isPlain || Object.keys(value).length > 0
}

/**
 * Throw if the caller sets an option that this provider does not support. The types of the options are
 * for all providers. An ignored filter gives wrong records, and an ignored offset the first page again.
 *
 * @param method - Such as `stripe.listInvoices`
 * @param when - The case in which it does not, such as `in variants`
 */
export function refuseOptions<T extends object>(
  method: string,
  options: T | undefined,
  unsupported: readonly (keyof T & string)[],
  when?: string
): void {
  const given = unsupported.filter((name) => isGiven(name, options?.[name]))
  if (given.length === 0) return
  const names = [given.join(', '), when].filter(Boolean).join(' ')
  throw new Error(`${method}() does not support ${names}, so nothing was done.`)
}
