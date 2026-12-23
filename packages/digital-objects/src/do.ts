/**
 * DO() - Unified Digital Object Definition
 *
 * A self-contained, portable, type-safe definition that includes:
 * - Schema (description-first, string default)
 * - Relationships (cascades: -> ~> <- <~)
 * - Functions (code + generative)
 * - Events (onNounEvent)
 * - Schedules (everyInterval, cron)
 * - Migrations (migrate.N hooks)
 *
 * Each DO knows all its children/instances.
 * Definition stored at key '$' in DO's storage.
 *
 * @example
 * const Startup = DO({
 *   $type: 'Startup',
 *   $version: 3,
 *   name: 'Name of the startup',
 *   stage: 'Seed | SeriesA | SeriesB',
 *   founders: ['Co-founders ->Founder'],
 *   pitch: { mdx: 'Generate pitch for {name}' },
 *   onFounderCreated: (founder, $) => $.notify(founder),
 *   everyWeek: ($) => $.report(),
 *   'migrate.2': ($) => $.instances().forEach(s => s.stage ??= 'Seed'),
 * })
 */

import { printableError, thrownError } from '@org.ai/types'

// ============================================
// Type Inference from Description Strings
// ============================================

/** Parse enum from "A | B | C" string */
type ParseEnum<T extends string> = T extends `${infer A} | ${infer Rest}` ? A | ParseEnum<Rest> : T

/** Infer type from description string */
type InferFieldType<T> =
  // Type suffixes
  T extends `${string} (number)`
    ? number
    : T extends `${string} (date)`
    ? Date
    : T extends `${string} (boolean)`
    ? boolean
    : // Enum pattern
    T extends `${string} | ${string}`
    ? ParseEnum<T>
    : // Cascade patterns (extract the field type, not the cascade)
    T extends `${string} ->${string}`
    ? InferCascadeType<T>
    : T extends `${string} ~>${string}`
    ? InferCascadeType<T>
    : T extends `${string} <-${string}`
    ? InferCascadeType<T>
    : T extends `${string} <~${string}`
    ? InferCascadeType<T>
    : // Plain string
    T extends string
    ? string
    : // Array of strings
    T extends readonly [infer Item extends string]
    ? InferFieldType<Item>[]
    : // Array of objects
    T extends readonly [infer Item extends object]
    ? InferSchema<Item>[]
    : // Nested object
    T extends object
    ? InferSchema<T>
    : unknown

/** Extract type from cascade description */
type InferCascadeType<T extends string> = T extends `${string} ->${infer Type}`
  ? { $ref: Type }
  : T extends `${string} ~>${infer Type}`
  ? { $ref: Type }
  : T extends `${string} <-${infer Type}`
  ? { $ref: Type }
  : T extends `${string} <~${infer Type}`
  ? { $ref: Type }
  : unknown

/** Filter special keys from schema type */
type FilterSpecialKeys<K> = K extends `$${string}`
  ? K // Keep $type, $id, etc
  : K extends `on${Capitalize<string>}${string}`
  ? never
  : K extends `every${string}`
  ? never
  : K extends `migrate.${number}`
  ? never
  : K extends `${number} ${string}`
  ? never // cron
  : K

/** Infer full schema from definition */
type InferSchema<T> = {
  [K in keyof T as FilterSpecialKeys<K & string>]: InferFieldType<T[K]>
}

// ============================================
// Cascade & Relationship Types
// ============================================

/**
 * Cascade/Relationship Operators:
 * ->   outgoing (create/link, can cascade generate)
 * <-   incoming (refs pointing to me)
 * <->  bidirectional (many-to-many)
 * ~>   outgoing + fuzzy (find existing, no dupes)
 * <~   incoming + fuzzy (vector/similarity search)
 * <~>  bidirectional + fuzzy
 */
type CascadeOperator = '->' | '<-' | '<->' | '~>' | '<~' | '<~>'

/**
 * Filter condition in relationship queries
 * e.g., status=active, mrr>1000, plan!=free
 */
interface FilterCondition {
  field: string
  operator: '=' | '!=' | '>' | '<' | '>=' | '<='
  value: string | number | boolean
}

interface CascadeDefinition {
  operator: CascadeOperator
  targetType: string
  predicate?: string | undefined // e.g., 'tenantOf' in '<- SaaSTenant.tenantOf'
  description: string
  isArray: boolean
  isFuzzy: boolean // uses vector/similarity search
  isBidirectional: boolean
  routeParam?: string | undefined // e.g., ':tenant' means instances are DOs
  filters?: FilterCondition[] | undefined
}

// ============================================
// Function Types
// ============================================

interface GenerativeFunctionDef {
  mdx: string
  schema?: Record<string, unknown>
  model?: 'best' | 'fast' | 'cost' | 'reasoning'
}

type CodeFunctionDef = (...args: unknown[]) => unknown

type FunctionDef = GenerativeFunctionDef | CodeFunctionDef

// ============================================
// Event & Schedule Types
// ============================================

type EventHandler<T = unknown> = (payload: T, $: DOContext) => void | Promise<void>
type ScheduleHandler = ($: DOContext) => void | Promise<void>
type MigrateHandler = ($: DOContext) => void | Promise<void>

// ============================================
// DO Context ($ parameter)
// ============================================

export interface DOContext {
  // Identity
  $id: string
  $type: string
  $version: number
  $extends?: string | undefined
  $parent?: string | undefined

  // Instance operations
  instances: () => DOInstance[]
  create: (id: string, data: Record<string, unknown>) => DOInstance
  get: (id: string) => DOInstance | null
  put: (id: string, data: Record<string, unknown>) => DOInstance
  delete: (id: string) => boolean

  /** Not supported yet: always rejects */
  cascade: (instance: DOInstance, field: string) => Promise<void>
  /** Not supported yet: always rejects */
  search: (instance: DOInstance, field: string) => Promise<void>

  // Function execution
  call: (name: string, ...args: unknown[]) => Promise<unknown>

  /** Not supported yet: always throws */
  emit: (event: string, payload: unknown) => void

  // Storage access
  storage: DOStorage
}

export interface DOStorage {
  get: <T = unknown>(key: string) => T | null
  put: <T = unknown>(key: string, value: T) => void
  delete: (key: string) => boolean
  list: (options?: { prefix?: string; limit?: number }) => Map<string, unknown>
}

export interface DOInstance {
  $id: string
  $type: string
  $version: number
  data: Record<string, unknown>
}

// ============================================
// DO Definition Type
// ============================================

export interface DODefinition {
  $type: string
  $id?: string
  $version?: number
  $context?: string
  $extends?: string // Parent type name for inheritance
  [key: string]: unknown
}

// ============================================
// Parsed Definition
// ============================================

interface ParsedField {
  name: string
  description: string
  type: 'string' | 'number' | 'date' | 'boolean' | 'enum' | 'object' | 'array'
  enumValues?: string[] | undefined
  cascade?: CascadeDefinition | undefined
  nested?: Record<string, ParsedField> | undefined
  arrayItem?: ParsedField | undefined
}

interface ParsedDefinition {
  $type: string
  $id?: string | undefined
  $version: number
  $context?: string | undefined
  $extends?: string | undefined
  fields: Record<string, ParsedField>
  cascades: Record<string, CascadeDefinition>
  functions: Record<string, FunctionDef>
  events: Record<string, EventHandler>
  schedules: Record<string, ScheduleHandler>
  crons: Record<string, ScheduleHandler>
  migrations: Record<number, MigrateHandler>
}

// ============================================
// Parsing Utilities
// ============================================

// Regex with optional description before operator. Operators are ordered longest first so that the
// longest one matches. In these three, a run of blanks is only read from its start, so that a long
// one takes linear time.
const CASCADE_REGEX = /^(.*?)(?<!\s)\s*(<~>|<->|<~|~>|<-|->)\s*(.+)$/
const TYPE_SUFFIX_REGEX = /(?<!\s)\s*\((number|date|boolean)\)\s*$/i
const ENUM_REGEX = /^[\w\s]+(\|[\w\s]+)+$/
const CRON_REGEX = /^([*\d,\-/]+)\s+([*\d,\-/]+)\s+([*\d,\-/]+)\s+([*\d,\-/]+)\s+([*\d,\-/]+)$/
const MIGRATE_REGEX = /^migrate\.(\d+)$/
const ROUTE_PARAM_REGEX = /^:(\w+)\s+(.+)$/ // :tenant ->Type
const TARGET_PREDICATE_REGEX = /^(\w+)\.(\w+)$/ // Type.predicate
const FILTER_REGEX = /\[([^\]]+)\]/ // [status=active, plan=Pro]
const FILTER_CONDITION_REGEX = /(\w+)\s*(=|!=|>=|<=|>|<)\s*(.+)/
const TEMPLATE_VAR_REGEX = /\{(\w+)\}/g

/**
 * Detect if a string contains template variables like {name}
 * Used to distinguish generative strings from regular field descriptions
 */
export function isGenerativeString(str: string): boolean {
  // Returns true if string has {varName} templates (not empty {})
  const matches = str.match(TEMPLATE_VAR_REGEX)
  return matches !== null && matches.length > 0
}

/**
 * Parse filter conditions like [status=active, mrr>1000]
 */
export function parseFilters(filterStr: string): FilterCondition[] {
  const conditions: FilterCondition[] = []
  const parts = filterStr.split(',').map((s) => s.trim())

  for (const part of parts) {
    const match = part.match(FILTER_CONDITION_REGEX)
    if (match) {
      const [, field, op, rawValue] = match
      if (!field || !rawValue) continue
      let value: string | number | boolean = rawValue.trim()

      // Type coercion
      if (value === 'true') value = true
      else if (value === 'false') value = false
      else if (!isNaN(Number(value))) value = Number(value)

      conditions.push({
        field,
        operator: op as FilterCondition['operator'],
        value,
      })
    }
  }

  return conditions
}

/**
 * Parse cascade/relationship definitions
 *
 * Formats:
 *   'Description ->Type'           - outgoing to Type
 *   '<- Type.predicate'            - incoming via predicate
 *   ':param ->Type'                - outgoing, instances are DOs
 *   '->Type[status=active]'        - with filter
 *   '<~> Type.predicate'           - fuzzy bidirectional
 */
export function parseCascade(value: string): { description: string; cascade?: CascadeDefinition } {
  // Check for route parameter prefix (:param)
  let routeParam: string | undefined
  let parseValue = value

  const routeMatch = value.match(ROUTE_PARAM_REGEX)
  if (routeMatch && routeMatch[1] && routeMatch[2]) {
    routeParam = routeMatch[1]
    parseValue = routeMatch[2]
  }

  // Match cascade operator
  const match = parseValue.match(CASCADE_REGEX)
  if (!match) return { description: value }

  const [, rawDescription = '', operator, targetPart = ''] = match
  const op = operator as CascadeOperator
  const description = rawDescription.trim()

  // Parse target: could be 'Type', 'Type.predicate', or 'Type[filters]'
  let targetType: string
  let predicate: string | undefined
  let filters: FilterCondition[] | undefined

  // Extract filters if present
  let targetClean = targetPart.trim()
  const filterMatch = targetClean.match(FILTER_REGEX)
  if (filterMatch && filterMatch[1]) {
    filters = parseFilters(filterMatch[1])
    targetClean = targetClean.replace(FILTER_REGEX, '').trim()
  }

  // Check for Type.predicate format
  const predicateMatch = targetClean.match(TARGET_PREDICATE_REGEX)
  if (predicateMatch && predicateMatch[1]) {
    targetType = predicateMatch[1]
    predicate = predicateMatch[2]
  } else {
    targetType = targetClean
  }

  // Use targetType as description if none provided
  const finalDescription = description || `${targetType}${predicate ? '.' + predicate : ''}`

  return {
    description: finalDescription,
    cascade: {
      operator: op,
      targetType,
      predicate,
      description: finalDescription,
      isArray: false,
      isFuzzy: op.includes('~'),
      isBidirectional: op.includes('<') && op.includes('>') && op !== '<-' && op !== '<~',
      routeParam,
      filters,
    },
  }
}

export function parseFieldType(value: string): ParsedField['type'] {
  if (TYPE_SUFFIX_REGEX.test(value)) {
    const match = value.match(TYPE_SUFFIX_REGEX)
    if (match?.[1]) {
      return match[1].toLowerCase() as 'number' | 'date' | 'boolean'
    }
  }
  if (ENUM_REGEX.test(value)) return 'enum'
  return 'string'
}

export function parseEnumValues(value: string): string[] | undefined {
  if (!ENUM_REGEX.test(value)) return undefined
  return value.split('|').map((v) => v.trim())
}

export function parseField(name: string, value: unknown): ParsedField {
  // String field
  if (typeof value === 'string') {
    const { description, cascade } = parseCascade(value)
    const type = parseFieldType(description)
    return {
      name,
      description: description.replace(TYPE_SUFFIX_REGEX, '').trim(),
      type,
      enumValues: parseEnumValues(description),
      cascade,
    }
  }

  // Array field
  if (Array.isArray(value) && value.length === 1) {
    const item = value[0]
    if (typeof item === 'string') {
      const { description, cascade } = parseCascade(item)
      if (cascade) cascade.isArray = true
      return {
        name,
        description,
        type: 'array',
        cascade,
        arrayItem: {
          name: 'item',
          description,
          type: parseFieldType(description),
          enumValues: parseEnumValues(description),
        },
      }
    }
    if (typeof item === 'object' && item !== null) {
      return {
        name,
        description: `Array of ${name}`,
        type: 'array',
        arrayItem: {
          name: 'item',
          description: `${name} item`,
          type: 'object',
          nested: parseFields(item as Record<string, unknown>),
        },
      }
    }
  }

  // Nested object
  if (typeof value === 'object' && value !== null && !('mdx' in value)) {
    return {
      name,
      description: name,
      type: 'object',
      nested: parseFields(value as Record<string, unknown>),
    }
  }

  // Fallback
  return { name, description: name, type: 'string' }
}

function parseFields(obj: Record<string, unknown>): Record<string, ParsedField> {
  const fields: Record<string, ParsedField> = {}
  for (const [key, value] of Object.entries(obj)) {
    if (key.startsWith('$')) continue
    if (/^on[A-Z]/.test(key)) continue
    if (/^every[A-Z0-9]/.test(key)) continue
    if (CRON_REGEX.test(key)) continue
    if (MIGRATE_REGEX.test(key)) continue
    if (typeof value === 'function') continue
    if (typeof value === 'object' && value !== null && 'mdx' in value) continue
    // Skip generative strings (template variables)
    if (typeof value === 'string' && isGenerativeString(value)) continue

    fields[key] = parseField(key, value)
  }
  return fields
}

function parseDefinition(def: DODefinition): ParsedDefinition {
  const parsed: ParsedDefinition = {
    $type: def.$type,
    $id: def.$id as string | undefined,
    $version: (def.$version as number) || 1,
    $context: def.$context as string | undefined,
    $extends: def.$extends as string | undefined,
    fields: {},
    cascades: {},
    functions: {},
    events: {},
    schedules: {},
    crons: {},
    migrations: {},
  }

  for (const [key, value] of Object.entries(def)) {
    // Skip $-prefixed identity fields
    if (key.startsWith('$')) continue

    // Migration handlers: migrate.N
    const migrateMatch = key.match(MIGRATE_REGEX)
    if (migrateMatch && migrateMatch[1] && typeof value === 'function') {
      parsed.migrations[parseInt(migrateMatch[1], 10)] = value as MigrateHandler
      continue
    }

    // Event handlers: onNounEvent
    if (/^on[A-Z]/.test(key) && typeof value === 'function') {
      parsed.events[key] = value as EventHandler
      continue
    }

    // Schedule handlers: everyInterval
    if (/^every[A-Z0-9]/.test(key) && typeof value === 'function') {
      parsed.schedules[key] = value as ScheduleHandler
      continue
    }

    // Cron handlers: '* * * * *'
    if (CRON_REGEX.test(key) && typeof value === 'function') {
      parsed.crons[key] = value as ScheduleHandler
      continue
    }

    // Functions: code or generative
    if (typeof value === 'function') {
      parsed.functions[key] = value as CodeFunctionDef
      continue
    }
    if (typeof value === 'object' && value !== null && 'mdx' in value) {
      parsed.functions[key] = value as GenerativeFunctionDef
      continue
    }

    // String with template vars -> generative function
    if (typeof value === 'string' && isGenerativeString(value)) {
      parsed.functions[key] = { mdx: value }
      continue
    }

    // Fields (may include cascades)
    const field = parseField(key, value)
    parsed.fields[key] = field
    if (field.cascade) {
      parsed.cascades[key] = field.cascade
    }
  }

  return parsed
}

// ============================================
// DigitalObjectDefinition Class
// ============================================

/** The migrations that run now. A second start of the same storage waits for them. */
const migrating = new WeakMap<DOStorage, Promise<void>>()

/**
 * The ID of the object that a storage belongs to, which is kept in it. Undefined if the storage does not
 * keep it, or where Workers gives no random numbers, which is outside a request.
 */
function markOf(storage: DOStorage): string | undefined {
  try {
    const mark = storage.get<string>('$bound')
    if (mark) return mark
    storage.put('$bound', crypto.randomUUID())
    return storage.get<string>('$bound') ?? undefined
  } catch {
    return undefined
  }
}

const isPromiseLike = (value: unknown): value is PromiseLike<unknown> =>
  typeof (value as PromiseLike<unknown> | null | undefined)?.then === 'function'

export class DigitalObjectDefinition<T extends DODefinition = DODefinition> {
  readonly $type: string
  readonly $id?: string | undefined
  readonly $version: number
  readonly $context?: string | undefined
  readonly $extends?: string | undefined

  private _raw: T
  private _parsed: ParsedDefinition
  private _storage?: DOStorage | undefined
  private _context?: DOContext | undefined
  private _ready?: Promise<void> | undefined
  /** Whether `bind()` returned this. Then it has one storage forever. */
  private _isBound = false
  /** What a definition that `bind()` did not return uses. It has no state of its own. */
  private _shared?:
    | {
        bound: DigitalObjectDefinition<T>
        storage: DOStorage | undefined
        mark?: string | undefined
      }
    | 'several'
    /** The first `bind()` failed, so there is no storage to use */
    | 'failed'
    | undefined
  private _memoryInstances = new Map<string, Record<string, unknown>>()

  constructor(definition: T, storage?: DOStorage) {
    this._raw = definition
    this._parsed = parseDefinition(definition)
    this.$type = this._parsed.$type
    this.$id = this._parsed.$id
    this.$version = this._parsed.$version
    this.$context = this._parsed.$context
    this.$extends = this._parsed.$extends
    this._storage = storage
  }

  // ========================================
  // Storage Binding
  // ========================================

  /**
   * Returns this definition with its records in `storage`, and runs the migrations that the storage has
   * not had yet. Keep what it returns, and use that: one definition can serve many storages.
   *
   * @example
   * ```ts
   * const Startup = DO({ $type: 'Startup', name: 'Name' })
   *
   * class StartupObject extends DurableObject {
   *   startups: typeof Startup
   *   constructor(ctx: DurableObjectState, env: Env) {
   *     super(ctx, env)
   *     // toStorage() makes a DOStorage of ctx.storage. Make one for each instance of the class.
   *     this.startups = Startup.bind(toStorage(ctx.storage))
   *     ctx.blockConcurrencyWhile(() => this.startups.ready())
   *   }
   * }
   * ```
   *
   * The definition itself also uses the storage, as long as it is the only one. After it is bound to a
   * second one, `create()`, `get()`, `put()`, `delete()`, `instances()` and `ready()` of the definition
   * itself throw. Until then it also works after that object restarts, unless its `$bound` was lost: after
   * `deleteAll()`, or if the constructor failed for another reason. The definition itself then throws.
   * What `bind()` returns always works. Do not copy `$bound` to the storage of another object.
   *
   * What it returns is a copy. Assignments such as `Startup.$version = 5` after `bind()` do not reach it.
   * An extension of it, `startups({ … })`, has no storage until you bind that too. A subclass with
   * `#private` fields does not work with it, because the copy does not have them. Tests that bind one
   * definition of a module to a new storage each time must use what `bind()` returns.
   *
   * Migrations run in order. The version of each is recorded after it finished. The first that fails
   * stops them, and the next start goes on with it. A migration does not run in a transaction. If it
   * fails or the object crashes, what it wrote until then can stay, and the next start runs it again
   * from its beginning.
   *
   * If none is async, they are done when this returns, and it throws if one fails. Otherwise wait for
   * {@link ready} before you use the object. A second start waits for the migrations of the first only
   * if it gets the same `DOStorage` object. With two adapters for one `ctx.storage`, both run them.
   */
  bind(storage: DOStorage): this {
    const bound = this._withStorage(storage)
    bound._context = bound._createContext()
    const before = this._shared
    if (!this._isBound) this._share(bound, storage)

    const running = migrating.get(storage)
    let done: Promise<void> | undefined
    try {
      done = running ? running.then(() => bound._migrate()) : bound._migrate()
    } catch (error) {
      // A constructor that fails takes back what it wrote, also `$bound`. The next start of this object
      // would then look like another one.
      const hadStorage =
        before === 'several' || (typeof before === 'object' ? before.storage : this._storage)
      if (!this._isBound) this._shared = hadStorage ? before : 'failed'
      throw error
    }
    if (!done) return bound
    migrating.set(storage, done)
    const free = () => {
      if (migrating.get(storage) === done) migrating.delete(storage)
    }
    done.then(free, free)
    // A promise of its own, so that a failure is reported if nobody waits for it
    bound._ready = done.then(() => {})
    return bound
  }

  /** A copy that keeps its records only here, or in memory without a storage */
  private _withStorage(storage: DOStorage | undefined): this {
    return Object.assign(Object.create(Object.getPrototypeOf(this)), this, {
      _storage: storage,
      _context: undefined,
      _ready: undefined,
      _isBound: true,
      _shared: undefined,
    })
  }

  /** Lets the definition itself use what `bind()` returns, unless it already has another storage */
  private _share(bound: this, storage: DOStorage): void {
    if (this._shared === 'several') return
    const mark = markOf(storage)
    const shared = this._shared === 'failed' ? undefined : this._shared
    const before = shared?.storage ?? this._storage
    const isSame = !before || before === storage || (mark !== undefined && mark === shared?.mark)
    this._shared = isSame ? { bound, storage, mark } : 'several'
  }

  /** What has the records: this, if `bind()` returned it, or else what the only `bind()` returned */
  private _bound(): DigitalObjectDefinition<T> {
    if (this._isBound) return this
    if (this._shared === 'several') {
      throw new Error(
        `${this.$type} is bound to more than one storage, so the definition itself cannot tell which ` +
          'one to use. Use what bind() returns: const bound = definition.bind(storage)'
      )
    }
    if (this._shared === 'failed') {
      throw new Error(
        `bind() of ${this.$type} did not finish, so the definition has no storage. Bind it again first.`
      )
    }
    this._shared ??= { bound: this._withStorage(this._storage), storage: this._storage }
    return this._shared.bound
  }

  /**
   * Resolves when the migrations that {@link bind} started are done. Rejects if one failed, also if
   * that was in another start of the same storage, for which this one waited.
   *
   * It has no time limit: a migration that never ends cannot be stopped, and to go on without it
   * could run two at once. Set a limit where you wait, and restart the object then.
   */
  async ready(): Promise<void> {
    await this._bound()._ready
  }

  private _createContext(): DOContext {
    return {
      $id: this.$id || '',
      $type: this.$type,
      $version: this.$version,
      $extends: this.$extends,
      $parent: this.$context,

      instances: () => this.instances(),
      create: (id, data) => this.create(id, data),
      get: (id) => this.get(id),
      put: (id, data) => this.put(id, data),
      delete: (id) => this.delete(id),

      cascade: async (instance, field) => {
        throw new Error(
          `$.cascade() is not supported yet, so nothing was generated for '${field}' of ${instance.$id}`
        )
      },

      search: async (instance, field) => {
        throw new Error(
          `$.search() is not supported yet, so nothing was looked for in '${field}' of ${instance.$id}`
        )
      },

      call: async (name, ...args) => {
        return this.call(name, ...args)
      },

      emit: (event) => {
        const error = new Error(`$.emit() is not supported yet, so '${event}' was not sent`)
        notSent.add(error)
        throw error
      },

      storage: this._storage!,
    }
  }

  /** Runs the migrations that are due. Returns a promise only if one of them does. */
  private _migrate(): Promise<void> | undefined {
    const storage = this._storage!
    const stored = storage.get<number>('$version') || 0
    const due = Object.keys(this._parsed.migrations)
      .map(Number)
      .filter((version) => version > stored && version <= this.$version)
      .sort((a, b) => a - b)

    const next = (): Promise<void> | undefined => {
      for (let version = due.shift(); version !== undefined; version = due.shift()) {
        const done = version
        console.log(`Running migration to version ${done}`)
        const result: unknown = this._parsed.migrations[done]!(this._context!)
        if (isPromiseLike(result)) {
          return Promise.resolve(result).then(() => {
            storage.put('$version', done)
            return next()
          })
        }
        storage.put('$version', done)
      }
      // Store/update definition
      storage.put('$', this.toJSON())
      storage.put('$version', this.$version)
      return undefined
    }
    return next()
  }

  // ========================================
  // Schema Access
  // ========================================

  get fields(): Record<string, ParsedField> {
    return this._parsed.fields
  }

  get cascades(): Record<string, CascadeDefinition> {
    return this._parsed.cascades
  }

  get functions(): Record<string, FunctionDef> {
    return this._parsed.functions
  }

  get events(): Record<string, EventHandler> {
    return this._parsed.events
  }

  get schedules(): Record<string, ScheduleHandler> {
    return this._parsed.schedules
  }

  get crons(): Record<string, ScheduleHandler> {
    return this._parsed.crons
  }

  get migrations(): Record<number, MigrateHandler> {
    return this._parsed.migrations
  }

  // ========================================
  // Instance Management
  // ========================================

  /** Get all instances of this DO type */
  instances(): DOInstance[] {
    if (!this._isBound) return this._bound().instances()

    const instances: DOInstance[] = []

    if (this._storage) {
      const entries = this._storage.list({ prefix: '' })
      for (const [key, value] of entries) {
        // Skip system keys
        if (key.startsWith('$')) continue
        if (typeof value !== 'object' || value === null) continue

        instances.push({
          $id: key,
          $type: this.$type,
          $version: ((value as Record<string, unknown>)['$version'] as number) || this.$version,
          data: value as Record<string, unknown>,
        })
      }
    } else {
      // Use in-memory instances when no storage is bound
      for (const [key, value] of this._memoryInstances) {
        instances.push({
          $id: key,
          $type: this.$type,
          $version: ((value as Record<string, unknown>)['$version'] as number) || this.$version,
          data: value,
        })
      }
    }

    return instances
  }

  /** Get a specific instance by ID */
  get(id: string): DOInstance | null {
    if (!this._isBound) return this._bound().get(id)

    let data: Record<string, unknown> | null = null

    if (this._storage) {
      data = this._storage.get<Record<string, unknown>>(id)
    } else {
      data = this._memoryInstances.get(id) || null
    }

    if (!data) return null

    return {
      $id: id,
      $type: this.$type,
      $version: (data['$version'] as number) || this.$version,
      data,
    }
  }

  /** Create a new instance */
  create(id: string, data: Record<string, unknown>): DOInstance {
    if (!this._isBound) return this._bound().create(id, data)

    const instance: DOInstance = {
      $id: id,
      $type: this.$type,
      $version: this.$version,
      data: { ...data, $version: this.$version },
    }

    if (this._storage) {
      this._storage.put(id, instance.data)
    } else {
      this._memoryInstances.set(id, instance.data)
    }

    // Trigger onCreate event if exists
    const eventName = `on${this.$type}Created`
    if (this._parsed.events[eventName]) {
      // Create context if not exists (for in-memory mode)
      const ctx = this._context || this._createContext()
      this._handle(eventName, instance, ctx)
    }

    return instance
  }

  /** Update an instance */
  put(id: string, data: Record<string, unknown>): DOInstance {
    if (!this._isBound) return this._bound().put(id, data)

    const existing = this.get(id)
    const instance: DOInstance = {
      $id: id,
      $type: this.$type,
      $version: this.$version,
      data: { ...data, $version: this.$version },
    }

    if (this._storage) {
      this._storage.put(id, instance.data)
    } else {
      this._memoryInstances.set(id, instance.data)
    }

    // Trigger onUpdate event if exists
    const eventName = `on${this.$type}Updated`
    if (this._parsed.events[eventName] && this._context) {
      this._handle(eventName, { previous: existing, current: instance }, this._context)
    }

    return instance
  }

  /** Delete an instance */
  delete(id: string): boolean {
    if (!this._isBound) return this._bound().delete(id)

    const instance = this.get(id)
    if (!instance) return false

    if (this._storage) {
      this._storage.delete(id)
    } else {
      this._memoryInstances.delete(id)
    }

    // Trigger onDelete event if exists
    const eventName = `on${this.$type}Deleted`
    if (this._parsed.events[eventName] && this._context) {
      this._handle(eventName, instance, this._context)
    }

    return true
  }

  /**
   * Run an event handler, without waiting for it. The change is stored already, so there is only a
   * warning if the handler cannot run, if it is async and fails, or if it stops at `$.emit()`. Any
   * other error of a handler that is not async reaches the caller, as before.
   */
  private _handle(eventName: string, payload: unknown, ctx: DOContext): void {
    const handler = this._parsed.events[eventName]!
    if (textHandlers.has(handler)) {
      console.warn(
        `[digital-objects] '${eventName}' of ${this.$type} was not run: it was parsed from text`
      )
      return
    }
    const warn = (error: unknown) =>
      console.warn(
        `[digital-objects] '${eventName}' of ${this.$type} failed, but the change is stored:`,
        printableError(thrownError(error, 'The handler'))
      )
    try {
      // Also for any other object with a then()
      Promise.resolve(handler(payload, ctx)).catch(warn)
    } catch (error) {
      if (!notSent.has(Object(error))) throw error
      warn(error)
    }
  }

  // ========================================
  // Function Execution
  // ========================================

  /**
   * Call a code function by name.
   *
   * Rejects for a generative function, because nothing here asks a model. Read its definition from
   * {@link functions} to do that yourself. Rejects also for a function that
   * {@link DigitalObjectDefinition.parse} read from text, which is not run.
   */
  async call(name: string, ...args: unknown[]): Promise<unknown> {
    const fn = this._parsed.functions[name]
    if (!fn) {
      throw new Error(`Function '${name}' not found`)
    }

    // Code function
    if (typeof fn === 'function') {
      return fn(...args)
    }

    // Generative function (MDX)
    if ('mdx' in fn) {
      throw new Error(
        `'${name}' is a generative function, which is not supported by call() yet. ` +
          `Give its definition in functions['${name}'] to a model yourself.`
      )
    }

    throw new Error(`Unknown function type for '${name}'`)
  }

  // ========================================
  // Serialization
  // ========================================

  /** Serialize to JSON object */
  toJSON(): Record<string, unknown> {
    const json: Record<string, unknown> = {
      $type: this.$type,
      $version: this.$version,
    }

    if (this.$id) json['$id'] = this.$id
    if (this.$context) json['$context'] = this.$context

    // Serialize fields (raw values)
    for (const [key, value] of Object.entries(this._raw)) {
      if (key.startsWith('$')) continue

      // Functions become strings
      if (typeof value === 'function') {
        json[key] = value.toString()
        continue
      }

      // Everything else passes through
      json[key] = value
    }

    return json
  }

  /** Serialize to JSON string */
  toString(): string {
    return JSON.stringify(this.toJSON(), null, 2)
  }

  /** Parse from JSON string or object */
  static parse<T extends DODefinition>(
    input: string | Record<string, unknown>
  ): DigitalObjectDefinition<T> {
    const obj = typeof input === 'string' ? JSON.parse(input) : input

    // Convert function strings back to functions
    const def: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(obj)) {
      if (typeof value === 'string' && isFunctionString(value)) {
        def[key] = parseFunction(key, value)
      } else {
        def[key] = value
      }
    }

    return new DigitalObjectDefinition(def as T)
  }
}

// ============================================
// Function String Detection & Parsing
// ============================================

function isFunctionString(str: string): boolean {
  const trimmed = str.trim()
  return (
    (trimmed.startsWith('(') && trimmed.includes('=>')) ||
    trimmed.startsWith('async (') ||
    trimmed.startsWith('function') ||
    trimmed.startsWith('async function') ||
    /^\w+\s*=>/.test(trimmed)
  )
}

/** The errors of `$.emit()` */
const notSent = new WeakSet<object>()

/** The functions that `parse()` read from text */
const textHandlers = new WeakSet<object>()

/** A stand-in for a function that is only known as text. For safety, the text is never run. */
function parseFunction(name: string, code: string): () => never {
  const fn = (): never => {
    throw new Error(
      `'${name}' was parsed from text, and to run such a function is not supported. Define it in code.`
    )
  }
  textHandlers.add(fn)
  // toJSON() writes this
  fn.toString = () => code
  return Object.assign(fn, { _code: code })
}

// ============================================
// DO() Factory Function
// ============================================

/**
 * Callable definition type - can be called to create extended definitions
 * @example
 * const Startup = DO({ $type: 'Startup', name: 'Name' })
 * const TechStartup = Startup({ $type: 'TechStartup', techStack: ['Stack'] })
 */
export type CallableDefinition<T extends DODefinition = DODefinition> =
  DigitalObjectDefinition<T> & {
    <U extends Partial<DODefinition>>(extension: U): CallableDefinition<T & U>
  }

/**
 * Make a DigitalObjectDefinition callable for extension
 * Uses a function wrapper since Proxy apply only works on function targets
 */
function makeCallable<T extends DODefinition>(
  definition: DigitalObjectDefinition<T>,
  rawDef: T
): CallableDefinition<T> {
  // Create a callable function that extends the definition
  const callable = function (extension: Partial<DODefinition>) {
    // Merge parent definition with extension
    const merged = {
      ...rawDef,
      ...extension,
      // Track lineage
      $extends: rawDef.$type,
      // Merge $version: extension wins if specified, otherwise inherit
      $version: extension.$version ?? rawDef.$version ?? 1,
    }
    return DO(merged as T & typeof extension)
  } as CallableDefinition<T>

  // Copy all properties and methods from the definition to the callable
  Object.setPrototypeOf(callable, Object.getPrototypeOf(definition))

  // Copy own properties
  const props = Object.getOwnPropertyDescriptors(definition)
  for (const [key, descriptor] of Object.entries(props)) {
    Object.defineProperty(callable, key, descriptor)
  }

  // Also copy the private fields by proxying property access
  return new Proxy(callable, {
    get(target, prop, receiver) {
      // What it returns can be extended too
      if (prop === 'bind') {
        return (storage: DOStorage) => makeCallable(definition.bind(storage), rawDef)
      }
      // First check if it's on the callable function itself
      if (prop in target) {
        const value = Reflect.get(target, prop, receiver)
        // Bind methods to the definition instance
        if (typeof value === 'function' && prop !== 'constructor') {
          return value.bind(definition)
        }
        return value
      }
      // Then check the definition instance
      const value = Reflect.get(definition, prop, definition)
      // Bind methods to the definition instance
      if (typeof value === 'function' && prop !== 'constructor') {
        return value.bind(definition)
      }
      return value
    },
    set(target, prop, value) {
      return Reflect.set(definition, prop, value, definition)
    },
  })
}

export function DO<T extends DODefinition>(
  definition: T | string,
  storage?: DOStorage
): CallableDefinition<T> {
  if (typeof definition === 'string') {
    const parsed = DigitalObjectDefinition.parse<T>(definition)
    return makeCallable(parsed, JSON.parse(definition) as T)
  }
  const dod = new DigitalObjectDefinition(definition, storage)
  if (storage) {
    dod.bind(storage)
  }
  return makeCallable(dod, definition)
}

// Attach parse method for convenience
DO.parse = DigitalObjectDefinition.parse

// ============================================
// Exports
// ============================================

export type {
  ParsedDefinition,
  ParsedField,
  CascadeDefinition,
  CascadeOperator,
  GenerativeFunctionDef,
  CodeFunctionDef,
  FunctionDef,
  EventHandler,
  ScheduleHandler,
  MigrateHandler,
  InferSchema,
  FilterCondition,
}
