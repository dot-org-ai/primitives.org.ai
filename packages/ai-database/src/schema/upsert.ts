import { isEntityExistsError } from '../errors.js'
import type { DBProvider } from './provider.js'

/**
 * Update a record, or create it when there is none. create() rejects an id that exists, so a
 * record that another caller creates in between is updated too.
 */
export async function upsertEntity(
  provider: DBProvider,
  type: string,
  id: string,
  data: Record<string, unknown>
): Promise<Record<string, unknown>> {
  if (await provider.get(type, id)) return provider.update(type, id, data)
  try {
    return await provider.create(type, id, data)
  } catch (error) {
    // The id can also belong to another type, which is not ours to update
    if (!isEntityExistsError(error) || !(await provider.get(type, id))) throw error
    return provider.update(type, id, data)
  }
}
