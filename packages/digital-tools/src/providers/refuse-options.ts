/** Whether an option asks for something. An offset of 0 and an empty list do not. */
function isGiven(value: unknown): boolean {
  return value != null && value !== 0 && !(Array.isArray(value) && value.length === 0)
}

/**
 * Throw if the caller sets an option that this provider does not support. The types of the options are
 * for all providers. An ignored filter gives wrong records, and an ignored offset the first page again.
 *
 * @param method - Such as `stripe.listInvoices`
 */
export function refuseOptions<T extends object>(
  method: string,
  options: T | undefined,
  unsupported: readonly (keyof T & string)[]
): void {
  const given = unsupported.filter((name) => isGiven(options?.[name]))
  if (given.length === 0) return
  throw new Error(`${method}() does not support ${given.join(', ')}, so nothing was done.`)
}
