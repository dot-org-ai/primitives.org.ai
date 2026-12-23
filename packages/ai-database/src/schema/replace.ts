import type { ParsedEntity } from '../types.js'
import type { DBProvider } from './provider.js'
import { clearKeptFields } from './remove-fields.js'
import { upsertEntity } from './upsert.js'

type Row = Record<string, unknown>

/**
 * Create a record, or give an existing one these fields and no others. Its id, type and dates stay.
 *
 * A field that is gone is `null` in a provider that cannot remove it.
 */
export async function replaceEntity(
  provider: DBProvider,
  type: string,
  id: string,
  data: Row,
  entity?: ParsedEntity
): Promise<Row> {
  // The provider sets these itself
  const managed = new Set(['createdAt', 'updatedAt', ...(provider.reservedFields ?? [])])
  const absent = (row: Row) =>
    Object.keys(row).filter(
      (field) => !field.startsWith('$') && !managed.has(field) && data[field] === undefined
    )
  // `author$matchedType` is written again with `author`
  const isWritten = (field: string) => data[field.replace(/\$\w+$/, '')] !== undefined

  const existing = await provider.get(type, id)
  const removed = absent(existing ?? {})
  const none = Object.fromEntries(removed.map((field) => [field, undefined]))
  const written = await upsertEntity(provider, type, id, { ...none, ...data }, entity)
  if (!existing) {
    // Another caller created the record in between, so this was an update that merged
    const isMerged = absent(written).some((field) => written[field] != null && !isWritten(field))
    return isMerged ? replaceEntity(provider, type, id, data, entity) : written
  }
  // One that was null already has nothing to clear
  const gone = removed.filter((field) => !isWritten(field) && existing[field] !== null)
  const { kept } = await clearKeptFields(provider, type, id, gone)
  return kept.length > 0 ? (await provider.get(type, id)) ?? written : written
}
