/**
 * Core types for Digital Objects
 *
 * A unified nouns/verbs/things/actions model that provides:
 * - Linguistic consistency (singular/plural, conjugations)
 * - Entity definitions (Nouns) and instances (Things)
 * - Action definitions (Verbs) and instances (Actions)
 * - Graph relationships through Actions
 * - Event sourcing and audit trails
 */

import { ValidationError } from './errors.js'
import type { ActionStatusType } from './action-status.js'

export { ActionStatus, type ActionStatusType } from './action-status.js'

/**
 * Query limit constants to prevent memory exhaustion
 */
export const DEFAULT_LIMIT = 100
export const MAX_LIMIT = 1000

/**
 * Maximum batch size to prevent DoS attacks
 */
export const MAX_BATCH_SIZE = 1000

/**
 * Direction for graph traversal
 */
export type Direction = 'in' | 'out' | 'both'

/**
 * Validates direction parameter for graph traversal methods.
 * @throws Error if direction is not 'in', 'out', or 'both'
 */
export function validateDirection(direction: string): Direction {
  if (direction !== 'in' && direction !== 'out' && direction !== 'both') {
    throw new Error(`Invalid direction: "${direction}". Must be "in", "out", or "both".`)
  }
  return direction
}

/** Refuses anything but the kinds that exportPage() knows */
export function validateExportKind(kind: unknown, filter?: ExportFilter): void {
  if (kind !== 'things' && kind !== 'actions')
    throw new ValidationError('Export things or actions', [
      { field: 'kind', message: 'Expected things or actions' },
    ])
  if (kind === 'actions' && filter)
    throw new ValidationError('Only an export of things has a filter', [
      { field: 'filter', message: 'Not allowed for actions' },
    ])
}

/**
 * Noun - Entity type definition with linguistic forms
 */
export interface Noun {
  name: string // 'Post', 'Author'
  singular: string // 'post', 'author'
  plural: string // 'posts', 'authors'
  slug: string // URL-safe: 'post', 'author'
  description?: string | undefined
  schema?: Record<string, FieldDefinition> | undefined
  createdAt: Date
}

export interface NounDefinition {
  name: string
  singular?: string | undefined // Auto-derived if not provided
  plural?: string | undefined // Auto-derived if not provided
  description?: string | undefined
  schema?: Record<string, FieldDefinition> | undefined
}

/**
 * NounRef - Reference to a Noun by name
 *
 * String alias that documents intent: this string identifies a Noun
 * (e.g., 'Customer', 'Order') registered in the ontology.
 */
export type NounRef = string

/**
 * ThingRef - Reference to a Thing by id
 *
 * String alias that documents intent: this string identifies a specific
 * Thing instance (Thing.id) — the entity playing a role in an Action.
 */
export type ThingRef = string

/**
 * ActionRef - Reference to an Action by id
 *
 * String alias that documents intent: this string identifies a specific
 * Action (Action.id) — used for parent/cause linkage between Actions.
 */
export type ActionRef = string

/**
 * FrameRole - Closed taxonomy of complement roles a Verb can take.
 *
 * Defined in CONTEXT.md. The literal `when`/`where` are carried directly
 * on Action (timestamp, location) and are not in this taxonomy.
 */
export type FrameRole =
  | 'subject'
  | 'object'
  | 'recipient'
  | 'source'
  | 'destination'
  | 'instrument'
  | 'topic'
  | 'cause'
  | 'manner'

/**
 * Frame - Set of complement roles a Verb declares.
 *
 * - `subject` is required ('any' permits any Noun, useful for permissive
 *   defaults when a Verb is declared without a specific subject restriction)
 * - `instrument` may reference a Tool literal
 * - `cause` links to a parent Action
 * - `manner` is an enum/string list, not a Thing reference
 */
export interface Frame {
  subject: NounRef | 'any'
  object?: NounRef | undefined
  recipient?: NounRef | undefined
  source?: NounRef | undefined
  destination?: NounRef | undefined
  instrument?: NounRef | 'Tool' | undefined
  topic?: NounRef | undefined
  cause?: 'Action' | undefined
  manner?: string[] | undefined
}

/**
 * VerbSource - Provenance taxonomy for canonical Verb registries.
 *
 * - `verbs.org.ai` — primary canonical registry (NOT YET PUBLISHED)
 * - `apqc` — APQC Process Classification Framework
 * - `onet` — O*NET occupational task taxonomy
 * - `domain` — domain-specific verb defined locally (default for user-defined)
 *
 * NOTE: As of 2026-05-05 none of `verbs.org.ai`, `process.org.ai`, or
 * `tasks.org.ai` are published. No canonical Verbs are pre-loaded into
 * the registry; defineVerb() defaults to `source: 'domain'` and
 * `canonical: false` until those upstream sources publish.
 */
export type VerbSource = 'verbs.org.ai' | 'apqc' | 'onet' | 'domain'

/**
 * Verb - Action definition with all conjugations
 *
 * Carries:
 * - linguistic conjugations (action/act/activity/event)
 * - reverse forms (reverseBy/reverseAt/reverseIn)
 * - optional Frame declaring complement-role types (SVO co-design)
 * - optional provenance (source) and canonicality flag
 *
 * `frame`, `source`, and `canonical` are optional for backward
 * compatibility. Verbs defined without a frame are treated as permissive
 * (effectively `{ subject: 'any' }`) by tools that consume frames.
 */
export interface Verb {
  name: string // 'create', 'publish'
  action: string // 'create' (imperative)
  act: string // 'creates' (3rd person)
  activity: string // 'creating' (gerund)
  event: string // 'created' (past participle)
  reverseBy?: string | undefined // 'createdBy'
  reverseAt?: string | undefined // 'createdAt'
  reverseIn?: string | undefined // 'createdIn'
  inverse?: string | undefined // 'delete'
  description?: string | undefined
  frame?: Frame | undefined // Complement-role declaration (SVO co-design)
  source?: VerbSource | undefined // Provenance; defaults to 'domain' when defining
  canonical?: boolean | undefined // True for pre-loaded canonical verbs; defaults to false
  createdAt: Date
}

export interface VerbDefinition {
  name: string
  // All forms auto-derived if not provided
  action?: string | undefined
  act?: string | undefined
  activity?: string | undefined
  event?: string | undefined
  reverseBy?: string | undefined
  reverseAt?: string | undefined
  reverseIn?: string | undefined
  inverse?: string | undefined
  description?: string | undefined
  frame?: Frame | undefined
  source?: VerbSource | undefined
  canonical?: boolean | undefined
}

/**
 * Thing - Entity instance
 */
export interface Thing<T = Record<string, unknown>> {
  id: string
  noun: string // References noun.name
  data: T
  createdAt: Date
  updatedAt: Date
}

/**
 * Action - Events + Relationships + Audit Trail (unified!)
 *
 * An action represents:
 * - A graph edge (subject --verb--> object)
 * - An event (something happened)
 * - An audit record (who did what when)
 *
 * `roles` carries the remaining Frame slots beyond subject/object
 * (recipient, source, destination, instrument, topic, cause, manner).
 * Values are ThingRef (a Thing.id) for entity-shaped roles, or string
 * for `manner` enum values. Optional for backward compatibility.
 */
export interface Action<T = Record<string, unknown>> {
  id: string
  verb: string // References verb.name
  subject?: string | undefined // Thing ID (actor/from)
  object?: string | undefined // Thing ID (target/to)
  roles?: Partial<Record<FrameRole, ThingRef | string>> | undefined // Remaining Frame slots
  data?: T | undefined // Payload/metadata
  status: ActionStatusType
  reason?: string | undefined // Why it is pending, or why it ended. See ActionState
  approval?: 'approved' | undefined // Allowed, whether or not it has started
  createdAt: Date
  completedAt?: Date | undefined
}

/**
 * Field definition for schemas
 *
 * Can be either a simple type string or an extended definition with options
 */
export type FieldDefinition = SimpleFieldType | ExtendedFieldDefinition

/**
 * Simple field type - just a type string
 */
export type SimpleFieldType =
  | PrimitiveType
  | `${string}.${string}` // Relation: 'Author.posts'
  | `[${string}.${string}]` // Array relation: '[Tag.posts]'
  | `${PrimitiveType}?` // Optional

/**
 * Extended field definition with options like required, default, etc.
 *
 * `stratum` classifies the mutation/composition rule for the field
 * (orthogonal to Frame, which classifies the role a Thing plays in an
 * Action). When unspecified, runtime providers treat the field as
 * `'expression'` (forgiving: always mutable).
 *
 * `variants` is required iff `stratum === 'composition'`; runtime
 * providers reject direct assignment to composition fields and require
 * mutation via `pickComposition(thingRef, fieldName, variantIdx)`.
 */
export interface ExtendedFieldDefinition {
  type: PrimitiveType | 'object' | 'array'
  required?: boolean
  default?: unknown
  stratum?: TokenStratum
  variants?: unknown[]
}

/**
 * TokenStratum - Field-level mutation/composition classification.
 *
 * Orthogonal to Frame (which classifies role in an Action). Strata:
 * - `frozen`      set once at creation; never mutates; identity-bearing
 * - `negotiable`  intentionally null; downstream stage may fill ONCE
 * - `expression`  free-form mutable content (default; prose, copy)
 * - `composition` bandit-eligible variants picked at render-time
 *
 * Runtime providers enforce mutation rules; see `pickComposition` for
 * the legitimate mutation path for `composition` fields.
 */
export type TokenStratum = 'frozen' | 'negotiable' | 'expression' | 'composition'

export type PrimitiveType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'json'
  | 'markdown'
  | 'url'

/**
 * Validation options for create/update operations
 */
export interface ValidationOptions {
  validate?: boolean | undefined
}

/**
 * List options for queries
 */
export interface ListOptions {
  limit?: number | undefined
  offset?: number | undefined
  /** Fields of the data of a thing or an action, and the values that they must equal */
  where?: Record<string, unknown> | undefined
  /**
   * A field of the data. Numbers come first, with true and false as 1 and 0, then text by code
   * point, then things without the field or with null in it. `desc` is the reverse.
   */
  orderBy?: string | undefined
  order?: 'asc' | 'desc' | undefined
}

/** Options of search(). Everything is applied before the limit. */
export interface ThingSearchOptions extends ListOptions {
  /** Find only things of this noun */
  noun?: string | undefined
}

/**
 * Action query options
 */
export interface ActionOptions extends ListOptions {
  verb?: string
  subject?: string
  object?: string
  status?: ActionStatusType | ActionStatusType[]
}

/** Part of an export: the records in storage order, and where the next page starts */
export interface ExportPage<Item> {
  items: Item[]
  /** Pass this as `after` for the next page. Absent when there is no more. */
  next?: number
}

/** Which things to export: those that meet all of these */
export interface ExportFilter {
  noun?: string | undefined
  where?: Record<string, unknown> | undefined
  /** Text that the data must contain, as in search() */
  query?: string | undefined
}

/** A page of an export ends once its data has this many characters: one RPC call carries 32 MiB */
export const EXPORT_PAGE_SIZE = 4_000_000

/**
 * DigitalObjectsProvider - Core storage interface
 *
 * Implementations: MemoryProvider, NS (DurableObject)
 */
export interface DigitalObjectsProvider {
  // Nouns
  defineNoun(def: NounDefinition): Promise<Noun>
  getNoun(name: string): Promise<Noun | null>
  listNouns(): Promise<Noun[]>

  // Verbs
  defineVerb(def: VerbDefinition): Promise<Verb>
  getVerb(name: string): Promise<Verb | null>
  listVerbs(): Promise<Verb[]>

  // Things
  /** Rejects an id that exists, whatever its noun. Use update() or put() to change a thing. */
  create<T>(noun: string, data: T, id?: string, options?: ValidationOptions): Promise<Thing<T>>
  get<T>(id: string): Promise<Thing<T> | null>
  list<T>(noun: string, options?: ListOptions): Promise<Thing<T>[]>
  /** Every match, however many there are. Use `list()` with `where` for one page. */
  find<T>(noun: string, where: Partial<T>): Promise<Thing<T>[]>
  update<T>(id: string, data: Partial<T>, options?: ValidationOptions): Promise<Thing<T>>
  /**
   * Creates the thing with this id, or replaces all of it, including its noun and creation time.
   * Must be atomic: if it fails, the old thing stays. `putThing()` also works without this method.
   *
   * A client has this method also if its server is too old for it. It rejects then with an
   * `UnsupportedError` (`code: 'UNSUPPORTED'`), and nothing has changed.
   */
  put?<T>(noun: string, data: T, id: string, options?: ValidationOptions): Promise<Thing<T>>
  delete(id: string): Promise<boolean>
  search<T>(query: string, options?: ThingSearchOptions): Promise<Thing<T>[]>

  // Actions (events + edges)
  perform<T>(verb: string, subject?: string, object?: string, data?: T): Promise<Action<T>>
  getAction<T>(id: string): Promise<Action<T> | null>
  listActions<T>(options?: ActionOptions): Promise<Action<T>[]>
  deleteAction(id: string): Promise<boolean>

  // Graph traversal (via actions)
  related<T>(
    id: string,
    verb?: string,
    direction?: Direction,
    options?: ListOptions
  ): Promise<Thing<T>[]>
  edges<T>(
    id: string,
    verb?: string,
    direction?: Direction,
    options?: ListOptions
  ): Promise<Action<T>[]>

  // Batch operations
  createMany<T>(noun: string, items: T[]): Promise<Thing<T>[]>
  updateMany<T>(updates: Array<{ id: string; data: Partial<T> }>): Promise<Thing<T>[]>
  deleteMany(ids: string[]): Promise<boolean[]>
  performMany<T>(
    actions: Array<{ verb: string; subject?: string; object?: string; data?: T }>
  ): Promise<Action<T>[]>

  /**
   * Reads all things or all actions in pages of at most 1,000, also those whose noun or verb is
   * not defined. Records that stay are read exactly once, whatever is created or deleted between
   * two pages. `exportJSONL()` and `createSnapshot()` also work without this method.
   */
  exportPage?(
    kind: 'things',
    after?: number,
    filter?: ExportFilter
  ): Promise<ExportPage<Thing<unknown>>>
  exportPage?(kind: 'actions', after?: number): Promise<ExportPage<Action<unknown>>>

  // Token strata (L0 — orthogonal to Frame)
  // Optional for backward compatibility; MemoryProvider implements them.
  stratumOf?(nounRef: NounRef, fieldName: string): TokenStratum
  compositionFields?(nounRef: NounRef): { field: string; variants: unknown[] }[]
  pickComposition?(thingRef: ThingRef, fieldName: string, variantIdx: number): Promise<void>

  // Lifecycle
  close?(): Promise<void>
}
