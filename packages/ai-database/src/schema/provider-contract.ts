// Keep the base adapter contract independent of schema parsing and optional provider features.

export interface ListOptions {
  where?: Record<string, unknown>
  orderBy?: string
  order?: 'asc' | 'desc'
  limit?: number
  offset?: number
  /**
   * Suppress errors and return empty array instead of throwing.
   * Useful for graceful degradation when the database is unavailable.
   */
  suppressErrors?: boolean
  /**
   * Error handler callback. If provided, errors are passed to this callback
   * instead of being thrown. The callback can return a fallback value.
   */
  onError?: (error: Error) => unknown[] | void
}

export interface SearchOptions extends ListOptions {
  fields?: string[]
  minScore?: number
}

/**
 * A transaction wraps get/put/delete operations and applies them atomically.
 *
 * Writes are buffered until commit() is called. On rollback(), all buffered
 * writes are discarded. Reading within a transaction sees buffered writes.
 */
export interface Transaction {
  /** Get an entity (reads buffered writes first, then falls through to provider) */
  get(type: string, id: string): Promise<Record<string, unknown> | null>

  /** Create an entity (buffered until commit) */
  create(
    type: string,
    id: string | undefined,
    data: Record<string, unknown>
  ): Promise<Record<string, unknown>>

  /** Update an entity as DBProvider.update() does (buffered until commit) */
  update(type: string, id: string, data: Record<string, unknown>): Promise<Record<string, unknown>>

  /** Delete an entity (buffered until commit) */
  delete(type: string, id: string): Promise<boolean>

  /** Create a relationship (buffered until commit) */
  relate(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string,
    metadata?: { matchMode?: 'exact' | 'fuzzy'; similarity?: number; matchedType?: string }
  ): Promise<void>

  /** Apply all buffered writes atomically */
  commit(): Promise<void>

  /** Discard all buffered writes */
  rollback(): Promise<void>
}

/**
 * Database provider interface that adapters must implement
 */
export interface DBProvider {
  /**
   * True if each search() reads every record of the type, so that one list() costs no more. Then
   * `~>` and `<~` use list() instead, and list() without a limit must return every record.
   */
  readonly searchReadsAll?: boolean

  /** Fields of a record that hold values of the provider (optional), and lose any other */
  readonly reservedFields?: readonly string[]

  /** Get an entity */
  get(type: string, id: string): Promise<Record<string, unknown> | null>

  /** List entities */
  list(type: string, options?: ListOptions): Promise<Record<string, unknown>[]>

  /** Search entities */
  search(type: string, query: string, options?: SearchOptions): Promise<Record<string, unknown>[]>

  /**
   * Create an entity, and store it under `id` if there is one. `ai-database` gives every record that
   * it makes a UUID. Rejects with an error that isEntityExistsError() recognizes when the id is
   * taken, and then changes nothing. A provider that keeps `createdAt` and `updatedAt` sets both itself and
   * ignores values in `data`, here and in update(). Store a date of your own under another name.
   *
   * If a provider returns another `$id` than it was given, even only in another spelling, undo never
   * removes that entity, because the provider could have had it before. It names it. If the provider
   * reports an error instead, nobody knows the id, so the entity stays and is not named.
   *
   * Do not return one new entity to two callers, as an upsert by name can. If the call fails whose
   * id it has, undo deletes the entity, and nothing tells the other caller.
   */
  create(
    type: string,
    id: string | undefined,
    data: Record<string, unknown>
  ): Promise<Record<string, unknown>>

  /**
   * Update an entity by merging `data` into it. A field set to `undefined` is removed, and one set
   * to `null` is stored as null. Rejects when the entity does not exist.
   */
  update(type: string, id: string, data: Record<string, unknown>): Promise<Record<string, unknown>>

  /** Delete an entity */
  delete(type: string, id: string): Promise<boolean>

  /** Get related entities */
  related(type: string, id: string, relation: string): Promise<Record<string, unknown>[]>

  /** Create a relationship */
  relate(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string,
    metadata?: { matchMode?: 'exact' | 'fuzzy'; similarity?: number; matchedType?: string }
  ): Promise<void>

  /** Remove a relationship */
  unrelate(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string
  ): Promise<void>

  /**
   * Take back a create() (optional). Removes the entity only if it is still the one that create()
   * returned as `created`, which is that same object, even if others have updated it since. Never
   * touches relations. Does nothing when the entity is gone or belongs to another caller. Without
   * this method, undo leaves records with a caller's own id.
   */
  undoCreate?(type: string, id: string, created: Record<string, unknown>): Promise<void>

  /**
   * Whether a relation exists (optional). For providers that can hold two records with the same id,
   * of two types, or whose related() cannot answer. `toType` is wrong if a union names another type
   * than that of the record. If no such record exists, a relation to one of another type with that
   * id counts.
   */
  hasRelation?(
    fromType: string,
    fromId: string,
    relation: string,
    toType: string,
    toId: string
  ): Promise<boolean>

  /** Begin a transaction (optional - not all providers support this) */
  beginTransaction?(): Promise<Transaction>
}
