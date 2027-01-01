import type { DBProvider } from './provider.js'

/**
 * Make sure that an update which set `fields` to `undefined` left no value in them.
 *
 * `undefined` removes a field, but a provider that sends JSON can lose it on the way. A field that
 * is still there is set to `null` instead.
 *
 * @returns The fields that were still there, and those of them that have a value even now
 */
export async function clearKeptFields(
  provider: DBProvider,
  type: string,
  id: string,
  fields: string[]
): Promise<{ kept: string[]; uncleared: string[] }> {
  if (fields.length === 0) return { kept: [], uncleared: [] }
  const updated = await provider.get(type, id)
  const kept = fields.filter((field) => updated?.[field] !== undefined)
  if (kept.length === 0) return { kept, uncleared: [] }
  await provider.update(type, id, Object.fromEntries(kept.map((field) => [field, null])))
  const cleared = await provider.get(type, id)
  return { kept, uncleared: kept.filter((field) => cleared?.[field] != null) }
}
