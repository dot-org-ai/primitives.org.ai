/**
 * NS Client - HTTP client wrapper for NS Durable Object
 *
 * Allows using NS like a regular DigitalObjectsProvider via HTTP.
 */

import type {
  DigitalObjectsProvider,
  Noun,
  NounDefinition,
  Verb,
  VerbDefinition,
  Thing,
  Action,
  ListOptions,
  ThingSearchOptions,
  ActionOptions,
  ExportPage,
  ExportFilter,
} from './types.js'
import { validateListOptions } from './list-options.js'
import { validateExportKind } from './types.js'
import {
  NotFoundError,
  ServerError,
  NetworkError,
  UnsupportedError,
  ValidationError,
} from './errors.js'
import { toJSON } from './record-json.js'
import { encodeUpdate } from './removed-fields.js'

type ActionJSON<T> = Omit<Action<T>, 'createdAt' | 'completedAt'> & {
  createdAt: string
  completedAt?: string
}

function decodeAction<T>({ createdAt, completedAt, ...action }: ActionJSON<T>): Action<T> {
  return {
    ...action,
    createdAt: new Date(createdAt),
    ...(completedAt !== undefined && { completedAt: new Date(completedAt) }),
  }
}

export interface NSClientOptions {
  /** Base URL of the NS worker */
  baseUrl: string
  /** Namespace ID. The server refuses any but the one it grants, and uses that when this is absent. */
  namespace?: string
  /** Custom fetch function, for Workers Service Bindings or to send the caller's credentials */
  fetch?: typeof fetch
}

/** The own fields of a record, so that a name such as `toString` is absent */
const fields = (data: unknown): Record<string, unknown> => Object.assign(Object.create(null), data)

/** An address drops `.` and `..`, also if they are encoded, so a request would go to another route */
function requireAddressable(id: string): void {
  if (id === '.' || id === '..')
    throw new ValidationError(`An address cannot have "${id}" as an id or name`, [
      { field: 'id', message: 'Must not be "." or ".."' },
    ])
}

/** An id or a name as a part of the path */
function segment(id: string): string {
  requireAddressable(id)
  return encodeURIComponent(id)
}

/** Older namespaces ignore some filters. Keep unrelated rows out of their responses. */
function meets(
  { noun, data }: { noun?: string; data?: unknown },
  filter: ExportFilter = {}
): boolean {
  return (
    (filter.noun === undefined || noun === filter.noun) &&
    Object.entries(filter.where ?? {}).every(([key, value]) => fields(data)[key] === value)
  )
}

/** Older namespaces ignore the names of removed fields, and answer with the thing as it is now */
function requireRemoved({ id, data }: Thing<unknown>, remove: string[] = []): void {
  const kept = remove.filter((name) => Object.hasOwn(data as object, name))
  if (kept.length > 0)
    throw new ServerError(
      `${id} still has ${kept.join(
        ', '
      )}, because this NS cannot remove a field. It stored the rest of the update. Update the NS Worker.`,
      501
    )
}

function setWhere(params: URLSearchParams, where: Record<string, unknown> = {}): void {
  for (const [key, value] of Object.entries(where)) {
    params.set(`where.${key}`, JSON.stringify(value) ?? '')
  }
}

function setOptions(params: URLSearchParams, options: ListOptions = {}): void {
  // An older NS does not refuse all of them
  validateListOptions(options)
  const { limit, offset, orderBy, order, where } = options
  if (limit !== undefined) params.set('limit', String(limit))
  if (offset) params.set('offset', String(offset))
  if (orderBy) params.set('orderBy', orderBy)
  if (order) params.set('order', order)
  setWhere(params, where)
}

/**
 * NSClient - Class-based HTTP client for NS Durable Object
 *
 * Provides a DigitalObjectsProvider interface over HTTP, allowing
 * Workers to communicate with NS Durable Objects via fetch.
 *
 * @example
 * ```ts
 * // From a Cloudflare Worker
 * const client = new NSClient({
 *   baseUrl: 'https://ns.example.com',
 *   namespace: 'my-tenant',
 * })
 *
 * const post = await client.create('Post', { title: 'Hello' })
 * ```
 *
 * @example
 * ```ts
 * // With Service Binding
 * const client = new NSClient({
 *   baseUrl: 'http://ns', // Service binding name
 *   namespace: 'my-tenant',
 *   fetch: env.NS.fetch.bind(env.NS), // Service binding fetch
 * })
 * ```
 */
export class NSClient implements DigitalObjectsProvider {
  private readonly baseUrl: string
  private readonly namespace: string | undefined
  private readonly fetchFn: typeof fetch

  constructor(options: NSClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '')
    this.namespace = options.namespace
    this.fetchFn = options.fetch ?? fetch
  }

  private url(path: string, extraParams?: URLSearchParams): string {
    const params = new URLSearchParams()
    if (this.namespace !== undefined) params.set('ns', this.namespace)
    if (extraParams) {
      extraParams.forEach((value, key) => params.append(key, value))
    }
    const query = params.toString()
    return `${this.baseUrl}${path}${query && `?${query}`}`
  }

  private async request<T>(
    path: string,
    init?: RequestInit,
    extraParams?: URLSearchParams
  ): Promise<T> {
    let res: Response
    try {
      res = await this.fetchFn(this.url(path, extraParams), {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...init?.headers,
        },
      })
    } catch (error) {
      // Network errors (connection refused, timeout, etc.)
      const message = error instanceof Error ? error.message : 'Network request failed'
      throw new NetworkError(message, error instanceof Error ? error : undefined)
    }

    if (!res.ok) {
      const text = await res.text()

      // 404 - Not Found
      if (res.status === 404) {
        // NS answers so only if it does not know the route. Putting a thing never misses one.
        if (init?.method === 'PUT' && text.includes('Endpoint not found')) {
          throw new UnsupportedError('This NS has no PUT /things/:id. Update the NS Worker.')
        }
        throw new NotFoundError('Resource', path)
      }

      // 5xx - Server errors
      if (res.status >= 500) {
        throw new ServerError(`NS request failed: ${res.status} ${text}`, res.status)
      }

      // Other HTTP errors (4xx except 404)
      throw new ServerError(`NS request failed: ${res.status} ${text}`, res.status)
    }

    return res.json() as Promise<T>
  }

  // ==================== Nouns ====================

  async defineNoun(def: NounDefinition): Promise<Noun> {
    return this.request('/nouns', {
      method: 'POST',
      body: toJSON(def),
    })
  }

  async getNoun(name: string): Promise<Noun | null> {
    try {
      return await this.request(`/nouns/${segment(name)}`)
    } catch (error) {
      if (error instanceof NotFoundError) {
        return null
      }
      throw error
    }
  }

  async listNouns(): Promise<Noun[]> {
    return this.request('/nouns')
  }

  // ==================== Verbs ====================

  async defineVerb(def: VerbDefinition): Promise<Verb> {
    return this.request('/verbs', {
      method: 'POST',
      body: toJSON(def),
    })
  }

  async getVerb(name: string): Promise<Verb | null> {
    try {
      return await this.request(`/verbs/${segment(name)}`)
    } catch (error) {
      if (error instanceof NotFoundError) {
        return null
      }
      throw error
    }
  }

  async listVerbs(): Promise<Verb[]> {
    return this.request('/verbs')
  }

  // ==================== Things ====================

  async create<T>(noun: string, data: T, id?: string): Promise<Thing<T>> {
    if (id !== undefined) requireAddressable(id)
    return this.request('/things', {
      method: 'POST',
      body: toJSON({ noun, data, id }),
    })
  }

  async get<T>(id: string): Promise<Thing<T> | null> {
    try {
      return await this.request(`/things/${segment(id)}`)
    } catch (error) {
      if (error instanceof NotFoundError) {
        return null
      }
      throw error
    }
  }

  async list<T>(noun: string, options?: ListOptions): Promise<Thing<T>[]> {
    return this.requestThings('/things', new URLSearchParams({ noun }), options)
  }

  /** Request things with these options. */
  private async requestThings<T>(
    path: string,
    params: URLSearchParams,
    options?: ThingSearchOptions
  ): Promise<Thing<T>[]> {
    if (options?.noun !== undefined) params.set('noun', options.noun)
    setOptions(params, options)

    const results = await this.request<Thing<T>[]>(path, undefined, params)
    return results.filter((thing) => meets(thing, options))
  }

  async find<T>(noun: string, where: Partial<T>): Promise<Thing<T>[]> {
    const filter = { noun, where: where as Record<string, unknown> }
    const things: Thing<T>[] = []
    let after: number | undefined
    do {
      const page = await this.exportPage('things', after, filter)
      things.push(...(page.items as Thing<T>[]))
      after = page.next
    } while (after !== undefined)
    return things
  }

  async update<T>(id: string, data: Partial<T>): Promise<Thing<T>> {
    const update = encodeUpdate(data)
    const thing = await this.request<Thing<T>>(`/things/${segment(id)}`, {
      method: 'PATCH',
      body: toJSON(update),
    })
    requireRemoved(thing, update.remove)
    return thing
  }

  /**
   * Creates the thing with this id, or replaces all of it.
   *
   * @throws UnsupportedError if the NS Worker is too old for this. It has changed nothing then.
   */
  async put<T>(noun: string, data: T, id: string): Promise<Thing<T>> {
    return this.request(`/things/${segment(id)}`, {
      method: 'PUT',
      body: toJSON({ noun, data }),
    })
  }

  async delete(id: string): Promise<boolean> {
    const result = await this.request<{ deleted: boolean }>(`/things/${segment(id)}`, {
      method: 'DELETE',
    })
    return result.deleted
  }

  async search<T>(query: string, options?: ThingSearchOptions): Promise<Thing<T>[]> {
    return this.requestThings('/search', new URLSearchParams({ q: query }), options)
  }

  // ==================== Actions ====================

  async perform<T>(verb: string, subject?: string, object?: string, data?: T): Promise<Action<T>> {
    const action = await this.request<ActionJSON<T>>('/actions', {
      method: 'POST',
      body: toJSON({ verb, subject, object, data }),
    })
    return decodeAction(action)
  }

  async getAction<T>(id: string): Promise<Action<T> | null> {
    try {
      return decodeAction(await this.request<ActionJSON<T>>(`/actions/${segment(id)}`))
    } catch (error) {
      if (error instanceof NotFoundError) {
        return null
      }
      throw error
    }
  }

  async listActions<T>(options?: ActionOptions): Promise<Action<T>[]> {
    const params = new URLSearchParams()
    if (options?.verb) params.set('verb', options.verb)
    if (options?.subject) params.set('subject', options.subject)
    if (options?.object) params.set('object', options.object)
    if (options?.status) {
      const statuses = [options.status].flat()
      // Without the parameter, the namespace would answer with every status
      if (statuses.length === 0) return []
      for (const status of statuses) params.append('status', status)
    }
    return this.requestActions('/actions', params, options)
  }

  private async requestActions<T>(
    path: string,
    params: URLSearchParams,
    options?: ListOptions
  ): Promise<Action<T>[]> {
    setOptions(params, options)
    const actions = await this.request<ActionJSON<T>[]>(path, undefined, params)
    return actions.filter((action) => meets(action, { where: options?.where })).map(decodeAction)
  }

  async deleteAction(id: string): Promise<boolean> {
    const result = await this.request<{ deleted: boolean }>(`/actions/${segment(id)}`, {
      method: 'DELETE',
    })
    return result.deleted
  }

  // ==================== Graph Traversal ====================

  async related<T>(
    id: string,
    verb?: string,
    direction?: 'out' | 'in' | 'both',
    options?: ListOptions
  ): Promise<Thing<T>[]> {
    const params = new URLSearchParams()
    if (verb) params.set('verb', verb)
    if (direction) params.set('direction', direction)
    return this.requestThings(`/related/${segment(id)}`, params, options)
  }

  async edges<T>(
    id: string,
    verb?: string,
    direction?: 'out' | 'in' | 'both',
    options?: ListOptions
  ): Promise<Action<T>[]> {
    const params = new URLSearchParams()
    if (verb) params.set('verb', verb)
    if (direction) params.set('direction', direction)
    return this.requestActions(`/edges/${segment(id)}`, params, options)
  }

  // ==================== Export ====================

  async exportPage(
    kind: 'things',
    after?: number,
    filter?: ExportFilter
  ): Promise<ExportPage<Thing<unknown>>>
  async exportPage(kind: 'actions', after?: number): Promise<ExportPage<Action<unknown>>>
  async exportPage(
    kind: 'things' | 'actions',
    after?: number,
    filter?: ExportFilter
  ): Promise<ExportPage<Thing<unknown> | Action<unknown>>> {
    validateExportKind(kind, filter)
    const params = new URLSearchParams()
    if (after !== undefined) params.set('after', String(after))
    if (filter?.noun !== undefined) params.set('noun', filter.noun)
    if (filter?.query !== undefined) params.set('q', filter.query)
    setWhere(params, filter?.where)
    try {
      if (kind === 'things') {
        const page = await this.request<ExportPage<Thing<unknown>>>(
          '/export/things',
          undefined,
          params
        )
        return { ...page, items: page.items.filter((thing) => meets(thing, filter)) }
      }
      const page = await this.request<ExportPage<ActionJSON<unknown>>>(
        '/export/actions',
        undefined,
        params
      )
      return { ...page, items: page.items.map(decodeAction) }
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error
      throw new UnsupportedError('This NS has no GET /export. Update the NS Worker.')
    }
  }

  // ==================== Batch Operations ====================

  async createMany<T>(noun: string, items: T[]): Promise<Thing<T>[]> {
    return this.request('/batch/things', {
      method: 'POST',
      body: toJSON({ noun, items }),
    })
  }

  async updateMany<T>(updates: Array<{ id: string; data: Partial<T> }>): Promise<Thing<T>[]> {
    const encoded = updates.map(({ id, data }) => ({ id, ...encodeUpdate(data) }))
    const things = await this.request<Thing<T>[]>('/batch/things', {
      method: 'PATCH',
      body: toJSON({ updates: encoded }),
    })
    things.forEach((thing, i) => requireRemoved(thing, encoded[i]?.remove))
    return things
  }

  async deleteMany(ids: string[]): Promise<boolean[]> {
    return this.request('/batch/things', {
      method: 'DELETE',
      body: toJSON({ ids }),
    })
  }

  async performMany<T>(
    actions: Array<{ verb: string; subject?: string; object?: string; data?: T }>
  ): Promise<Action<T>[]> {
    const results = await this.request<ActionJSON<T>[]>('/batch/actions', {
      method: 'POST',
      body: toJSON({ actions }),
    })
    return results.map(decodeAction)
  }

  // ==================== Lifecycle ====================

  async close(): Promise<void> {
    // No-op for HTTP client
  }
}

/**
 * Create an NS client that talks to the Durable Object via HTTP
 *
 * @deprecated Use `new NSClient(options)` instead for better TypeScript support
 */
export function createNSClient(options: NSClientOptions): DigitalObjectsProvider {
  return new NSClient(options)
}
