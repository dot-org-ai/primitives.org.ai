/** Client contracts for digital-objects. The caller supplies the transport and endpoint. */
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
  ExportPage,
  ExportFilter,
  Direction,
} from './types.js'

// ==================== API Type ====================

/**
 * DigitalObjectsAPI - Type-safe interface matching DigitalObjectsService RPC methods
 *
 * This interface mirrors all public methods on DigitalObjectsService so that
 * the RPC client provides full type safety when calling remote methods.
 */
export interface DigitalObjectsAPI {
  // Nouns
  defineNoun(def: NounDefinition): Promise<Noun>
  getNoun(name: string): Promise<Noun | null>
  listNouns(): Promise<Noun[]>

  // Verbs
  defineVerb(def: VerbDefinition): Promise<Verb>
  getVerb(name: string): Promise<Verb | null>
  listVerbs(): Promise<Verb[]>

  // Things (CRUD)
  create<T>(noun: string, data: T, id?: string): Promise<Thing<T>>
  get<T>(id: string): Promise<Thing<T> | null>
  list<T>(noun: string, options?: ListOptions): Promise<Thing<T>[]>
  update<T>(id: string, data: Partial<T>): Promise<Thing<T>>
  put<T>(noun: string, data: T, id: string): Promise<Thing<T>>
  delete(id: string): Promise<boolean>

  // Relationships
  relate<T>(subject: string, verb: string, object: string, data?: T): Promise<Action<T>>
  unrelate(subject: string, verb: string, object: string): Promise<boolean>
  related<T>(
    id: string,
    verb?: string,
    direction?: Direction,
    options?: ListOptions
  ): Promise<Thing<T>[]>

  // Actions
  perform<T>(verb: string, subject?: string, object?: string, data?: T): Promise<Action<T>>
  listActions<T>(options?: ActionOptions): Promise<Action<T>[]>
  deleteAction(id: string): Promise<boolean>

  // Export
  exportPage(
    kind: 'things',
    after?: number,
    filter?: ExportFilter
  ): Promise<ExportPage<Thing<unknown>>>
  exportPage(kind: 'actions', after?: number): Promise<ExportPage<Action<unknown>>>

  // Search
  search<T>(query: string, options?: ThingSearchOptions): Promise<Thing<T>[]>
}

// ==================== Client Options ====================

/**
 * Options for creating a digital objects RPC client
 */
export interface DigitalObjectsClientOptions {
  /** Authentication token or API key */
  token?: string
  /** Request timeout in milliseconds */
  timeout?: number
  /** Custom headers to include in requests */
  headers?: Record<string, string>
}

/** Remote methods always return a promise, including synchronous service methods. */
export type DigitalObjectsClientProxy = {
  [K in keyof DigitalObjectsAPI]: DigitalObjectsAPI[K] extends (...args: infer A) => infer R
    ? (...args: A) => Promise<Awaited<R>>
    : DigitalObjectsAPI[K]
}

export interface DigitalObjectsTransport<
  Client extends DigitalObjectsClientProxy = DigitalObjectsClientProxy
> {
  connect(url: string, options?: DigitalObjectsClientOptions): Client
}

/** Connect using the caller's transport, preserving its additional client features. */
export function createDigitalObjectsClient<Client extends DigitalObjectsClientProxy>(
  transport: DigitalObjectsTransport<Client>,
  url: string,
  options?: DigitalObjectsClientOptions
): Client {
  return transport.connect(url, options)
}
