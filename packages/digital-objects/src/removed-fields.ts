/**
 * An update removes each field that it sets to `undefined`. JSON has no `undefined`, so the names
 * of those fields travel beside the data. Only whole fields need a name: an update replaces a
 * nested object, and what is absent from the new one is gone.
 */
export interface JSONUpdate {
  data: Record<string, unknown>
  remove?: string[] | undefined
}

/** An update in the form that JSON keeps whole */
export function encodeUpdate<T>(data: T): { data: T; remove?: string[] } {
  const fields = Object.entries(data ?? {})
  const remove = fields.filter(([, value]) => value === undefined).map(([name]) => name)
  return { data, ...(remove.length > 0 && { remove }) }
}

export function decodeUpdate({ data, remove = [] }: JSONUpdate): Record<string, unknown> {
  return { ...data, ...Object.fromEntries(remove.map((name) => [name, undefined])) }
}
