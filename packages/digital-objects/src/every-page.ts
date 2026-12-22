/** Reads of a DigitalObjectsProvider that need more than one page. */
import { ValidationError } from './errors.js'
import { DEFAULT_LIMIT, MAX_LIMIT } from './types.js'
import type { Action, DigitalObjectsProvider, ExportFilter, ListOptions, Thing } from './types.js'

/**
 * Everything from the offset to the limit. Without a limit, a DBProvider returns all records,
 * but a DigitalObjectsProvider returns 100, and never more than 1,000 in one call.
 */
export async function everyPage<Item extends { id: string }>(
  read: (page: { limit: number; offset: number }) => Promise<Item[]>,
  { limit = Infinity, offset = 0 }: { limit?: number; offset?: number } = {}
): Promise<Item[]> {
  const all: Item[] = []
  let first: string | undefined
  for (;;) {
    // One call for what one call can give, so that a deletion cannot come between
    const size = limit <= MAX_LIMIT ? limit - all.length : Math.min(500, limit - all.length)
    const page = await read({ limit: size, offset: offset + all.length })
    if (first !== undefined && page[0]?.id === first)
      throw new Error('The provider ignores the offset. Update the NS Worker, if it is an NS.')
    first = page[0]?.id
    for (const item of page) all.push(item)
    // A page of 100 or more can be the most that a provider gives, and not the last one
    if (page.length < Math.min(size, DEFAULT_LIMIT) || all.length >= limit) return all
  }
}

/**
 * The same for things that meet a filter. `read` gives a page through an ordinary method.
 *
 * It reads from position to position where it can, so that a deletion during the read skips
 * nothing. An order, or a provider without exportPage(), needs an offset.
 */
export async function everyThing(
  provider: DigitalObjectsProvider,
  filter: ExportFilter,
  { limit = Infinity, offset = 0, orderBy }: ListOptions,
  read: (page: { limit: number; offset: number }) => Promise<Thing<unknown>[]>
): Promise<Thing<unknown>[]> {
  if (orderBy || limit <= MAX_LIMIT || !provider.exportPage)
    return everyPage(read, { limit, offset })
  const all: Thing<unknown>[] = []
  let after: number | undefined
  do {
    const page = await provider.exportPage('things', after, filter)
    all.push(...page.items)
    after = page.next
  } while (after !== undefined && all.length < offset + limit)
  return all.slice(offset, offset + limit)
}

/**
 * Every action with exactly this subject, verb and object
 *
 * listActions() takes an empty or missing value for no filter, so its answer can hold the relations
 * of others. A caller that deletes must not use it as it is.
 */
export async function relationActions(
  provider: DigitalObjectsProvider,
  subject: string,
  verb: string,
  object: string
): Promise<Action<unknown>[]> {
  for (const [field, value] of Object.entries({ subject, verb, object })) {
    if (typeof value !== 'string')
      throw new ValidationError(`The ${field} of a relation must be a string`, [
        { field, message: 'Expected a string' },
      ])
  }
  const actions = await everyPage((page) =>
    provider.listActions<unknown>({ verb, subject, object, ...page })
  )
  return actions.filter(
    (action) => action.subject === subject && action.verb === verb && action.object === object
  )
}
