import { ValidationError } from './errors.js'
import { requireThingId } from './schema-validation.js'
import type { DigitalObjectsProvider, Thing } from './types.js'

/**
 * Create the thing with this id, or replace all of it, including its noun.
 *
 * If this fails, a thing that exists stays as it was. A provider without `put()` cannot promise
 * that: there, the old thing is deleted first and put back, with a new `createdAt`, on failure.
 *
 * @throws AggregateError if a provider without `put()` could not put the old thing back
 */
export async function putThing<T>(
  provider: DigitalObjectsProvider,
  noun: string,
  data: T,
  id: string
): Promise<Thing<T>> {
  // Callers read these from files, and not every provider checks them
  const missing = [
    ...(typeof noun === 'string' && noun ? [] : ['noun']),
    ...(data === undefined ? ['data'] : []),
  ]
  if (missing.length)
    throw new ValidationError(
      `Thing ${id} has no ${missing.join(' and no ')}`,
      missing.map((field) => ({ field, message: 'Required' }))
    )

  if (id === undefined) return provider.create(noun, data)
  requireThingId(id)
  if (provider.put) return provider.put(noun, data, id)

  const existing = await provider.get(id)
  if (!existing) return provider.create(noun, data, id)
  await provider.delete(id)
  try {
    return await provider.create(noun, data, id)
  } catch (error) {
    try {
      await provider.create(existing.noun, existing.data, id)
    } catch (restoreError) {
      throw new AggregateError(
        [error, restoreError],
        `Replacing thing ${id} failed, and so did putting the old one back. ` +
          'It may be missing, or hold either the old or the new data'
      )
    }
    throw error
  }
}
