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

/** Everything of one kind in a provider without `exportPage()`, through its ordinary methods */
export async function* listed<Item extends { id: string }>(
  read: (page: { limit: number; offset: number }) => Promise<Item[]>
): AsyncGenerator<Item> {
  const size = DEFAULT_LIMIT
  let last: Item | undefined
  for (let offset = 0; ; ) {
    // Read the last record again: if it has moved, others have too, and some would be missed
    const page = await read(
      last ? { limit: size + 1, offset: offset - 1 } : { limit: size, offset }
    )
    if (last && page.shift()?.id !== last.id)
      throw new Error('The records changed while they were read. Try again while nothing writes.')
    if (!page.length) {
      // The last record alone is also what a provider gives that never returns more than one
      if (offset === 1 && (await read({ limit: size, offset })).length)
        throw new Error(
          'The provider gives only one record per page, or one was added. It needs exportPage(), or pages of at least 2 records.'
        )
      // A short page does not mean the end: the provider can have a lower limit of its own
      return
    }
    yield* page
    offset += page.length
    last = page.at(-1)
  }
}

export interface Relation {
  subject?: string | undefined
  verb: string
  object?: string | undefined
}

/** Whether two actions have the same subject, verb and object. An empty id is not a missing one. */
export const sameRelation = (a: Relation, b: Relation): boolean =>
  a.verb === b.verb &&
  (a.subject ?? undefined) === (b.subject ?? undefined) &&
  (a.object ?? undefined) === (b.object ?? undefined)

/** As it is after it was stored as JSON, whatever the order of the keys */
const stored = (data: unknown): string =>
  JSON.stringify(data ?? null, (_, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value
  )

interface Found {
  /** The IDs, oldest first, by what `stored()` gives for the data */
  ids: Map<string, string[]>
  /** False if only the first page is read */
  complete: boolean
}

/**
 * Finds actions by their content, for a caller that deletes many. It keeps what it has read, so the
 * caller must tell it what it performs and deletes.
 */
export class ActionFinder {
  readonly #provider: DigitalObjectsProvider
  readonly #relations = new Map<string, Found>()

  constructor(provider: DigitalObjectsProvider) {
    this.#provider = provider
  }

  #key({ subject, verb, object }: Relation): string {
    return JSON.stringify([verb, subject ?? null, object ?? null])
  }

  #add({ ids }: Found, { id, data }: { id: string; data?: unknown }): void {
    const key = stored(data)
    const equal = ids.get(key)
    if (equal) equal.push(id)
    else ids.set(key, [id])
  }

  async #read(relation: Relation, complete: boolean): Promise<Found> {
    const { subject, verb, object } = relation
    const filter = { verb, ...(subject && { subject }), ...(object && { object }) }
    const read = (page: { limit: number; offset?: number }) =>
      this.#provider.listActions<unknown>({ ...filter, ...page })
    const found: Found = { ids: new Map(), complete }
    const add = (action: Action<unknown>) => {
      if (sameRelation(action, relation)) this.#add(found, action)
    }
    if (complete) {
      for await (const action of listed(read)) add(action)
    } else {
      const page = await read({ limit: MAX_LIMIT })
      page.forEach(add)
      // A page of 100 or more can be the most that a provider gives, and not the last one
      found.complete = page.length < DEFAULT_LIMIT
    }
    this.#relations.set(this.#key(relation), found)
    return found
  }

  /** The ID of one of the actions with exactly this subject, verb, object and data */
  async find(action: Relation & { data?: unknown }): Promise<string | undefined> {
    const data = stored(action.data)
    const found = this.#relations.get(this.#key(action)) ?? (await this.#read(action, false))
    const id = found.ids.get(data)?.[0]
    if (id !== undefined || found.complete) return id
    return (await this.#read(action, true)).ids.get(data)?.[0]
  }

  /** Deletes one of these actions. False if there is none. */
  async delete(action: Relation & { data?: unknown }): Promise<boolean> {
    for (;;) {
      const id = await this.find(action)
      if (id === undefined) return false
      this.deleted(action, id)
      // False if somebody else has deleted it
      if (await this.#provider.deleteAction(id)) return true
    }
  }

  performed(relation: Relation, action: { id: string; data?: unknown }): void {
    const found = this.#relations.get(this.#key(relation))
    if (found?.complete) this.#add(found, action)
  }

  deleted(action: Relation & { data?: unknown }, id: string): void {
    const ids = this.#relations.get(this.#key(action))?.ids.get(stored(action.data))
    const index = ids?.indexOf(id) ?? -1
    if (index >= 0) ids!.splice(index, 1)
  }

  /** Every action with exactly this subject, verb and object is deleted */
  forget(relation: Relation): void {
    this.#relations.delete(this.#key(relation))
  }
}

/**
 * The actions with exactly this subject, verb and object, a page at a time. A page can be empty.
 *
 * listActions() takes an empty or missing value for no filter, so its answer can hold the relations
 * of others. A caller that deletes must not use it as it is.
 *
 * The caller must delete what it gets before it asks for more, or stop.
 */
async function* relationPages(
  provider: DigitalObjectsProvider,
  subject: string,
  verb: string,
  object: string
): AsyncGenerator<Action<unknown>[]> {
  for (const [field, value] of Object.entries({ subject, verb, object })) {
    if (typeof value !== 'string')
      throw new ValidationError(`The ${field} of a relation must be a string`, [
        { field, message: 'Expected a string' },
      ])
  }
  const filter = { subject, verb, object }
  const exact = (action: Action<unknown>) => sameRelation(action, filter)

  if (subject && verb && object) {
    // The first page each time, as the caller has deleted the one before. An offset could skip some.
    let first: string | undefined
    for (;;) {
      const page = await provider.listActions<unknown>({ ...filter, limit: MAX_LIMIT })
      if (first !== undefined && page[0]?.id === first)
        throw new Error('The provider did not delete an action')
      first = page[0]?.id
      yield page.filter(exact)
      // A page of 100 or more can be the most that a provider gives, and not the last one
      if (page.length < DEFAULT_LIMIT) return
    }
  }

  if (provider.exportPage) {
    // By position, so that a deletion meanwhile skips nothing
    let after: number | undefined
    do {
      const page = await provider.exportPage('actions', after)
      yield page.items.filter(exact)
      after = page.next
    } while (after !== undefined)
    return
  }

  // A deletion would move the rest, so all of them come at the end
  const found: Action<unknown>[] = []
  for await (const action of listed((page) =>
    provider.listActions<unknown>({ ...filter, ...page })
  ))
    if (exact(action)) found.push(action)
  yield found
}

/** Whether there is an action with exactly this subject, verb and object */
export async function hasRelation(...relation: Parameters<typeof relationPages>): Promise<boolean> {
  for await (const actions of relationPages(...relation)) if (actions.length) return true
  return false
}

/** Delete every action with exactly this subject, verb and object. True if there was one. */
export async function removeRelation(
  ...relation: Parameters<typeof relationPages>
): Promise<boolean> {
  let removed = false
  for await (const actions of relationPages(...relation))
    for (const { id } of actions) {
      await relation[0].deleteAction(id)
      removed = true
    }
  return removed
}
