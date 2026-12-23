import { isEntityExistsError } from '../errors.js'
import type { ParsedEntity } from '../types.js'
import type { DBProvider } from './provider.js'
import { withUnionTypes } from './union-types.js'

/**
 * Update a record, or create it when there is none. create() rejects an id that exists, so a
 * record that another caller creates in between is updated too.
 */
export async function upsertEntity(
  provider: DBProvider,
  type: string,
  id: string,
  data: Record<string, unknown>,
  /** The type in the schema, if it has one */
  entity?: ParsedEntity
): Promise<Record<string, unknown>> {
  const typed = (row: Record<string, unknown> | null) =>
    withUnionTypes(provider, entity, data, async () => row)
  const existing = await provider.get(type, id)
  if (existing) return provider.update(type, id, await typed(existing))
  try {
    return await provider.create(type, id, await typed(null))
  } catch (error) {
    // The id can also belong to another type, which is not ours to update
    const other = isEntityExistsError(error) ? await provider.get(type, id) : null
    if (!other) throw error
    return provider.update(type, id, await typed(other))
  }
}
