import { isEntityExistsError } from '../errors.js'
import type { ParsedEntity } from '../types.js'
import { rememberReads, writeFollowed } from './follow-ids.js'
import type { DBProvider } from './provider.js'
import { refuseEmptyIds, withUnionTypes } from './union-types.js'

type Row = Record<string, unknown>
/** `startSingle`: see writeFollowed() */
type Options = { startSingle?: boolean }

const REFERENCES = ['->', '~>']

/** Update a record. Its relations follow the ids that it is given. */
export async function updateEntity(
  provider: DBProvider,
  type: string,
  id: string,
  data: Row,
  entity: ParsedEntity | undefined,
  options?: Options
): Promise<Row> {
  const reader = rememberReads(provider)
  let before: Row | null | undefined
  const read = async () => (before ??= await provider.get(type, id))
  const typed = await withUnionTypes(reader, entity, data, read)
  const hasReference = [...(entity?.fields ?? [])].some(
    ([name, { operator }]) => Object.hasOwn(data, name) && REFERENCES.includes(operator ?? '')
  )
  // Without a record, the provider rejects the update
  if (!hasReference || !(await read())) return provider.update(type, id, typed)
  refuseEmptyIds(entity, data, before!)
  return writeFollowed(provider, type, id, typed, entity, before!, { ...options, reader })
}

/**
 * Update a record, or create it when there is none. create() rejects an id that exists, so a
 * record that another caller creates in between is updated too. The relations follow the ids.
 */
export async function upsertEntity(
  provider: DBProvider,
  type: string,
  id: string,
  data: Row,
  /** The type in the schema, if it has one */
  entity?: ParsedEntity,
  options?: Options
): Promise<Row> {
  const write = async (row: Row | null) => {
    refuseEmptyIds(entity, data, row ?? {})
    const reader = rememberReads(provider)
    const typed = await withUnionTypes(reader, entity, data, async () => row)
    return writeFollowed(provider, type, id, typed, entity, row, { ...options, reader })
  }
  const existing = await provider.get(type, id)
  if (existing) return write(existing)
  try {
    return await write(null)
  } catch (error) {
    // The id can also belong to another type, which is not ours to update
    const other = isEntityExistsError(error) ? await provider.get(type, id) : null
    if (!other) throw error
    return write(other)
  }
}
