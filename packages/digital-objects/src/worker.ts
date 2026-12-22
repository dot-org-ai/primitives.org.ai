/**
 * Worker Export - WorkerEntrypoint for RPC access to Digital Objects
 *
 * Exposes DigitalObjectsProvider methods via Cloudflare RPC, backed by MemoryProvider.
 * For durable storage, use the NS Durable Object in `digital-objects/ns`.
 *
 * @example
 * ```typescript
 * // wrangler.jsonc
 * {
 *   "services": [
 *     { "binding": "DIGITAL_OBJECTS", "service": "digital-objects" }
 *   ]
 * }
 *
 * // worker.ts - consuming service
 * export default {
 *   async fetch(request: Request, env: Env) {
 *     const service = env.DIGITAL_OBJECTS.open()
 *     const post = await service.create('Post', { title: 'Hello' })
 *     return Response.json(post)
 *   }
 * }
 * ```
 *
 * @packageDocumentation
 */

import { WorkerEntrypoint, RpcTarget } from 'cloudflare:workers'
import { relationActions } from './every-page.js'
import type {
  Noun,
  NounDefinition,
  Verb,
  VerbDefinition,
  Thing,
  Action,
  ListOptions,
  ThingSearchOptions,
  ActionOptions,
  Direction,
  ExportPage,
  ExportFilter,
} from './types.js'
import { MemoryProvider } from './memory-provider.js'
import { bindNamespace, checkNamespace, type NamespaceGrant } from './scope.js'

/**
 * Environment bindings for the worker
 */
export interface Env {
  NS?: DurableObjectNamespace
  /** The namespace that DigitalObjectsWorker serves. It refuses connections when this is absent. */
  NS_NAMESPACE?: string
}

/**
 * Global namespace registry for in-memory providers (used when no DO binding is available)
 * This enables namespace isolation and persistence across open() calls in tests
 */
const namespaceProviders = new Map<string, MemoryProvider>()

/**
 * Get or create a MemoryProvider for a namespace
 */
function getOrCreateProvider(namespace: string): MemoryProvider {
  let provider = namespaceProviders.get(namespace)
  if (!provider) {
    provider = new MemoryProvider()
    namespaceProviders.set(namespace, provider)
  }
  return provider
}

/**
 * DigitalObjectsService - RpcTarget wrapper around MemoryProvider
 *
 * Exposes all required methods as RPC-callable methods.
 * A host instantiates it with a grant, from configuration or an authenticated session.
 * The namespace stays fixed and access is checked on every call.
 */
export class DigitalObjectsService extends RpcTarget {
  readonly #authorize: () => Promise<string>

  constructor(grant: NamespaceGrant) {
    super()
    this.#authorize = bindNamespace(grant)
  }

  async #provider(): Promise<MemoryProvider> {
    return getOrCreateProvider(await this.#authorize())
  }

  // ==================== Nouns ====================

  async defineNoun(def: NounDefinition): Promise<Noun> {
    return (await this.#provider()).defineNoun(def)
  }

  async getNoun(name: string): Promise<Noun | null> {
    return (await this.#provider()).getNoun(name)
  }

  async listNouns(): Promise<Noun[]> {
    return (await this.#provider()).listNouns()
  }

  // ==================== Verbs ====================

  async defineVerb(def: VerbDefinition): Promise<Verb> {
    return (await this.#provider()).defineVerb(def)
  }

  async getVerb(name: string): Promise<Verb | null> {
    return (await this.#provider()).getVerb(name)
  }

  async listVerbs(): Promise<Verb[]> {
    return (await this.#provider()).listVerbs()
  }

  // ==================== Things (CRUD) ====================

  async create<T>(noun: string, data: T, id?: string): Promise<Thing<T>> {
    return (await this.#provider()).create(noun, data, id)
  }

  async get<T>(id: string): Promise<Thing<T> | null> {
    return (await this.#provider()).get(id)
  }

  async list<T>(noun: string, options?: ListOptions): Promise<Thing<T>[]> {
    return (await this.#provider()).list(noun, options)
  }

  async update<T>(id: string, data: Partial<T>): Promise<Thing<T>> {
    return (await this.#provider()).update(id, data)
  }

  async put<T>(noun: string, data: T, id: string): Promise<Thing<T>> {
    return (await this.#provider()).put(noun, data, id)
  }

  async delete(id: string): Promise<boolean> {
    return (await this.#provider()).delete(id)
  }

  // ==================== Relationships ====================

  /**
   * Create a relationship between two things
   * This is a convenience method that uses perform() under the hood
   */
  async relate<T>(subject: string, verb: string, object: string, data?: T): Promise<Action<T>> {
    return (await this.#provider()).perform(verb, subject, object, data)
  }

  /**
   * Remove a relationship between two things
   * Deletes every action with exactly this subject, verb and object
   */
  async unrelate(subject: string, verb: string, object: string): Promise<boolean> {
    const provider = await this.#provider()
    const actions = await relationActions(provider, subject, verb, object)
    for (const { id } of actions) await provider.deleteAction(id)
    return actions.length > 0
  }

  /**
   * Get things related to the given ID via relationships
   */
  async related<T>(
    id: string,
    verb?: string,
    direction: Direction = 'out',
    options?: ListOptions
  ): Promise<Thing<T>[]> {
    return (await this.#provider()).related(id, verb, direction, options)
  }

  // ==================== Actions ====================

  async perform<T>(verb: string, subject?: string, object?: string, data?: T): Promise<Action<T>> {
    return (await this.#provider()).perform(verb, subject, object, data)
  }

  async listActions<T>(options?: ActionOptions): Promise<Action<T>[]> {
    return (await this.#provider()).listActions(options)
  }

  async deleteAction(id: string): Promise<boolean> {
    return (await this.#provider()).deleteAction(id)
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
    return (await this.#provider()).exportPage(kind as 'things', after, filter)
  }

  // ==================== Search ====================

  async search<T>(query: string, options?: ThingSearchOptions): Promise<Thing<T>[]> {
    return (await this.#provider()).search(query, options)
  }
}

/**
 * DigitalObjectsWorker - WorkerEntrypoint for RPC access
 *
 * Provides `open()`, which returns an RpcTarget service with all DigitalObjectsProvider
 * methods. It serves the single namespace in the NS_NAMESPACE variable, from memory.
 * A host with several tenants authenticates each caller and constructs
 * DigitalObjectsService with that caller's grant.
 */
export class DigitalObjectsWorker extends WorkerEntrypoint<Env> {
  /**
   * Open the configured namespace and get an RPC-enabled service
   *
   * @param namespace - The namespace the caller expects. Any but the configured one is refused.
   * @returns DigitalObjectsService instance for RPC calls
   */
  open(namespace?: string): DigitalObjectsService {
    const granted = this.env.NS_NAMESPACE as string
    const service = new DigitalObjectsService({ namespace: granted })
    if (namespace != null) checkNamespace(granted, namespace)
    return service
  }

  /**
   * Alias of {@link open} for code that holds a direct instance of this class.
   *
   * @deprecated Use `open()`. This works only on a direct instance: on a service
   * binding `connect` is the built-in method that opens a TCP socket, so the call
   * never reaches this class.
   */
  connect(namespace?: string): DigitalObjectsService {
    return this.open(namespace)
  }
}

// WorkerEntrypoint IS the default export
export default DigitalObjectsWorker
