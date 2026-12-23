/**
 * In-memory implementation of DigitalObjectsProvider
 *
 * Used for testing and development. All data is stored in Maps.
 */

import type {
  DigitalObjectsProvider,
  ExportPage,
  ExportFilter,
  Noun,
  NounDefinition,
  Verb,
  VerbDefinition,
  Thing,
  Action,
  ListOptions,
  ThingSearchOptions,
  ActionOptions,
  ValidationOptions,
  Direction,
  FieldDefinition,
  ExtendedFieldDefinition,
  TokenStratum,
  NounRef,
  ThingRef,
} from './types.js'
import {
  DEFAULT_LIMIT,
  validateExportKind,
  MAX_LIMIT,
  EXPORT_PAGE_SIZE,
  MAX_BATCH_SIZE,
  validateDirection,
  ActionStatus,
} from './types.js'
import { deriveNoun, deriveVerb } from './linguistic.js'
import { requireThingId, validateData } from './schema-validation.js'
import { CreationTimes } from './creation-times.js'
import { ConflictError, NotFoundError, ValidationError, TokenStratumViolation } from './errors.js'

/**
 * Calculate effective limit with safety bounds
 */
function effectiveLimit(requestedLimit?: number): number {
  return Math.min(requestedLimit ?? DEFAULT_LIMIT, MAX_LIMIT)
}

/** The things whose fields equal those in `where` */
function matchingWhere<T>(things: Thing<T>[], where?: Record<string, unknown>): Thing<T>[] {
  if (!where) return things
  // Use Object.getOwnPropertyNames to also catch __proto__ which is not enumerable with Object.keys
  const keys = Object.getOwnPropertyNames(where)
  // Validate all field names before filtering
  for (const key of keys) validateWhereField(key)
  return things.filter(({ data }) =>
    keys.every((key) => (data as Record<string, unknown>)[key] === where[key])
  )
}

/** The records from the offset to the limit, with safety bounds */
function paged<Item>(items: Item[], options?: ListOptions): Item[] {
  const offset = Math.max(0, options?.offset ?? 0)
  return items.slice(offset, offset + effectiveLimit(options?.limit))
}

/** Applies `where`, then the order, the offset and the limit */
function selected<T>(things: Thing<T>[], options?: ListOptions): Thing<T>[] {
  const results = matchingWhere(things, options?.where)

  if (options?.orderBy) {
    const key = options.orderBy
    const dir = options.order === 'desc' ? -1 : 1
    results.sort((a, b) => {
      const aVal = (a.data as Record<string, unknown>)[key] as
        | string
        | number
        | boolean
        | null
        | undefined
      const bVal = (b.data as Record<string, unknown>)[key] as
        | string
        | number
        | boolean
        | null
        | undefined
      if (aVal == null && bVal == null) return 0
      if (aVal == null) return 1 * dir
      if (bVal == null) return -1 * dir
      if (aVal < bVal) return -1 * dir
      if (aVal > bVal) return 1 * dir
      return 0
    })
  }

  return paged(results, options)
}

function generateId(): string {
  return crypto.randomUUID()
}

// Dangerous field names that could enable prototype pollution or other attacks
const DANGEROUS_FIELDS = ['__proto__', 'constructor', 'prototype']

/**
 * Validates a where clause field name to prevent JSON path traversal and prototype pollution.
 * Throws ValidationError if the field name is invalid.
 *
 * Rejects:
 * - Dots (.) in field names (JSON path traversal)
 * - __proto__, constructor, prototype (prototype pollution)
 * - Special JSON path characters ([, ], $, @)
 */
function validateWhereField(field: string): void {
  // Check for dangerous prototype-related field names
  if (DANGEROUS_FIELDS.includes(field)) {
    throw new ValidationError(`Invalid where field: '${field}' is not allowed`, [
      { field, message: `Field name '${field}' is not allowed for security reasons` },
    ])
  }

  // Check for dots (JSON path traversal)
  if (field.includes('.')) {
    throw new ValidationError(`Invalid where field: '${field}' contains dots`, [
      { field, message: 'Field names cannot contain dots (JSON path traversal prevention)' },
    ])
  }

  // Check for special JSON path characters
  if (/[[\]$@]/.test(field)) {
    throw new ValidationError(`Invalid where field: '${field}' contains special characters`, [
      { field, message: 'Field names cannot contain special JSON path characters ([, ], $, @)' },
    ])
  }

  // Must match valid identifier pattern (starts with letter or underscore, followed by alphanumeric or underscore)
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(field)) {
    throw new ValidationError(`Invalid where field: '${field}'`, [
      {
        field,
        message: 'Field name must be a valid identifier (letters, numbers, underscores only)',
      },
    ])
  }
}

/**
 * Type guard for ExtendedFieldDefinition (object form, not the string sugar).
 */
function isExtendedFieldDefinition(def: FieldDefinition): def is ExtendedFieldDefinition {
  return typeof def === 'object' && def !== null && 'type' in def
}

/**
 * Resolve the effective TokenStratum for a field. Defaults to 'expression'
 * when unspecified (forgiving default per design §6).
 */
function resolveStratum(def: FieldDefinition | undefined): TokenStratum {
  if (def && isExtendedFieldDefinition(def) && def.stratum) {
    return def.stratum
  }
  return 'expression'
}

/**
 * Internal sentinel marking a value as set by `pickComposition()`,
 * bypassing the composition-direct-assignment guard in `update()`.
 */
const COMPOSITION_PICK = Symbol('digital-objects.composition-pick')

interface CompositionPickPatch {
  [COMPOSITION_PICK]: true
  field: string
  value: unknown
}

export class MemoryProvider implements DigitalObjectsProvider {
  private nouns = new Map<string, Noun>()
  private verbs = new Map<string, Verb>()
  private things = new Map<string, Thing>()
  private actions = new Map<string, Action>()
  private creationTimes = new CreationTimes()
  /** Where each record is in an export. A thing that is replaced keeps its place. */
  private thingPositions = new Map<string, number>()
  private actionPositions = new Map<string, number>()
  private lastPosition = 0

  // ==================== Nouns ====================

  async defineNoun(def: NounDefinition): Promise<Noun> {
    const derived = deriveNoun(def.name)
    const noun: Noun = {
      name: def.name,
      singular: def.singular ?? derived.singular,
      plural: def.plural ?? derived.plural,
      slug: derived.slug,
      description: def.description,
      schema: def.schema,
      createdAt: new Date(),
    }
    this.nouns.set(noun.name, noun)
    return noun
  }

  async getNoun(name: string): Promise<Noun | null> {
    return this.nouns.get(name) ?? null
  }

  async listNouns(): Promise<Noun[]> {
    return Array.from(this.nouns.values())
  }

  // ==================== Verbs ====================

  async defineVerb(def: VerbDefinition): Promise<Verb> {
    const derived = deriveVerb(def.name)
    // SVO co-design (aip-akqb): canonical Verb registries (verbs.org.ai,
    // process.org.ai, tasks.org.ai) are not yet published. defineVerb()
    // defaults `source: 'domain'` and `canonical: false` for user-defined
    // verbs; no canonical verbs are pre-loaded into the registry.
    const verb: Verb = {
      name: def.name,
      action: def.action ?? derived.action,
      act: def.act ?? derived.act,
      activity: def.activity ?? derived.activity,
      event: def.event ?? derived.event,
      reverseBy: def.reverseBy ?? derived.reverseBy,
      reverseAt: def.reverseAt ?? derived.reverseAt,
      reverseIn: def.reverseIn ?? derived.reverseIn,
      inverse: def.inverse,
      description: def.description,
      frame: def.frame,
      source: def.source ?? 'domain',
      canonical: def.canonical ?? false,
      createdAt: new Date(),
    }
    this.verbs.set(verb.name, verb)
    return verb
  }

  async getVerb(name: string): Promise<Verb | null> {
    return this.verbs.get(name) ?? null
  }

  async listVerbs(): Promise<Verb[]> {
    return Array.from(this.verbs.values())
  }

  // ==================== Things ====================

  async create<T>(
    noun: string,
    data: T,
    id?: string,
    options?: ValidationOptions
  ): Promise<Thing<T>> {
    // Validate data against noun schema if validation is enabled
    if (options?.validate) {
      const nounDef = this.nouns.get(noun)
      validateData(data as Record<string, unknown>, nounDef?.schema, options)
    }

    const thingId = id ?? generateId()
    requireThingId(thingId)
    if (this.things.has(thingId)) {
      throw new ConflictError(`create ${noun}/${thingId}: Entity already exists`)
    }

    return this.insert(noun, data, thingId)
  }

  async put<T>(noun: string, data: T, id: string, options?: ValidationOptions): Promise<Thing<T>> {
    requireThingId(id)
    if (options?.validate) {
      validateData(data as Record<string, unknown>, this.nouns.get(noun)?.schema, options)
    }

    const existing = this.things.get(id)
    if (existing) this.creationTimes.deleted(id, existing.createdAt)
    return this.insert(noun, data, id)
  }

  private insert<T>(noun: string, data: T, id: string): Thing<T> {
    const now = this.creationTimes.next(id)
    const thing: Thing<T> = {
      id,
      noun,
      data,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    }
    this.things.set(id, thing as Thing)
    if (!this.thingPositions.has(id)) this.thingPositions.set(id, ++this.lastPosition)
    return thing
  }

  async get<T>(id: string): Promise<Thing<T> | null> {
    return (this.things.get(id) as Thing<T>) ?? null
  }

  /**
   * Batch fetch multiple things by IDs
   * More efficient than N individual get() calls
   */
  async getMany<T>(ids: string[]): Promise<Thing<T>[]> {
    if (ids.length === 0) return []

    const results: Thing<T>[] = []
    for (const id of ids) {
      const thing = this.things.get(id)
      if (thing) {
        results.push(thing as Thing<T>)
      }
    }
    return results
  }

  async list<T>(noun: string, options?: ListOptions): Promise<Thing<T>[]> {
    const results = Array.from(this.things.values()).filter((t) => t.noun === noun) as Thing<T>[]
    return selected(results, options)
  }

  async find<T>(noun: string, where: Partial<T>): Promise<Thing<T>[]> {
    const things = Array.from(this.things.values()).filter((t) => t.noun === noun) as Thing<T>[]
    return matchingWhere(things, where as Record<string, unknown>)
  }

  async update<T>(id: string, data: Partial<T>, options?: ValidationOptions): Promise<Thing<T>> {
    const existing = this.things.get(id)
    if (!existing) {
      throw new NotFoundError('Thing', id)
    }

    // ── Token strata enforcement ──────────────────────────────────────
    // Detect the internal pickComposition() patch (bypasses the
    // composition-direct-assignment guard); otherwise enforce strata
    // against every field present in the patch.
    const pickPatch = data as unknown as Partial<CompositionPickPatch>
    const isCompositionPick = pickPatch && pickPatch[COMPOSITION_PICK] === true

    let effectivePatch: Partial<T> = data
    if (isCompositionPick) {
      const fieldName = pickPatch.field as string
      effectivePatch = { [fieldName]: pickPatch.value } as Partial<T>
    } else {
      const nounDef = this.nouns.get(existing.noun)
      const schema = nounDef?.schema
      if (schema) {
        const existingData = existing.data as Record<string, unknown>
        const patch = data as Record<string, unknown>
        for (const field of Object.keys(patch)) {
          const def = schema[field]
          const stratum = resolveStratum(def)
          if (stratum === 'frozen') {
            throw new TokenStratumViolation(
              `Field '${field}' is frozen and cannot be updated`,
              field,
              'frozen'
            )
          }
          if (stratum === 'composition') {
            throw new TokenStratumViolation(
              `Field '${field}' is a composition; use pickComposition() instead of direct assignment`,
              field,
              'composition'
            )
          }
          if (stratum === 'negotiable') {
            const current = existingData[field]
            if (current !== null && current !== undefined) {
              throw new TokenStratumViolation(
                `Field '${field}' is negotiable and already filled; cannot be re-filled`,
                field,
                'negotiable'
              )
            }
          }
        }
      }
    }

    // Merge data for validation
    const mergedData = { ...existing.data, ...effectivePatch } as T

    // Validate merged data against noun schema if validation is enabled
    if (options?.validate) {
      const nounDef = this.nouns.get(existing.noun)
      validateData(mergedData as Record<string, unknown>, nounDef?.schema, options)
    }

    // Ensure updatedAt is always strictly newer than createdAt
    const now = new Date()
    const updatedAt =
      now.getTime() <= existing.createdAt.getTime()
        ? new Date(existing.createdAt.getTime() + 1)
        : now

    const updated: Thing<T> = {
      ...existing,
      data: mergedData,
      updatedAt,
    }
    this.things.set(id, updated as Thing)
    return updated
  }

  async delete(id: string): Promise<boolean> {
    const thing = this.things.get(id)
    if (!thing) return false
    this.creationTimes.deleted(id, thing.createdAt)
    this.thingPositions.delete(id)
    return this.things.delete(id)
  }

  async search<T>(query: string, options?: ThingSearchOptions): Promise<Thing<T>[]> {
    const q = query.toLowerCase()
    const noun = options?.noun
    const results = Array.from(this.things.values()).filter(
      (t) =>
        (noun === undefined || t.noun === noun) && JSON.stringify(t.data).toLowerCase().includes(q)
    ) as Thing<T>[]
    return selected(results, options)
  }

  // ==================== Actions ====================

  async perform<T>(verb: string, subject?: string, object?: string, data?: T): Promise<Action<T>> {
    const action: Action<T> = {
      id: generateId(),
      verb,
      subject,
      object,
      data,
      status: ActionStatus.COMPLETED,
      createdAt: new Date(),
      completedAt: new Date(),
    }
    this.actions.set(action.id, action as Action)
    this.actionPositions.set(action.id, ++this.lastPosition)
    return action
  }

  async getAction<T>(id: string): Promise<Action<T> | null> {
    return (this.actions.get(id) as Action<T>) ?? null
  }

  async listActions<T>(options?: ActionOptions): Promise<Action<T>[]> {
    let results = Array.from(this.actions.values()) as Action<T>[]

    if (options?.verb) {
      results = results.filter((a) => a.verb === options.verb)
    }

    if (options?.subject) {
      results = results.filter((a) => a.subject === options.subject)
    }

    if (options?.object) {
      results = results.filter((a) => a.object === options.object)
    }

    if (options?.status) {
      const statuses = Array.isArray(options.status) ? options.status : [options.status]
      results = results.filter((a) => statuses.includes(a.status))
    }

    const offset = Math.max(0, options?.offset ?? 0)
    return results.slice(offset, offset + effectiveLimit(options?.limit))
  }

  async deleteAction(id: string): Promise<boolean> {
    this.actionPositions.delete(id)
    return this.actions.delete(id)
  }

  // ==================== Graph Traversal ====================

  async related<T>(
    id: string,
    verb?: string,
    direction: Direction = 'out',
    options?: ListOptions
  ): Promise<Thing<T>[]> {
    const validDirection = validateDirection(direction)
    const edgesList = this.matchingEdges(id, verb, validDirection)
    const relatedIds = new Set<string>()

    for (const edge of edgesList) {
      if (direction === 'out' || direction === 'both') {
        if (edge.subject === id && edge.object) {
          relatedIds.add(edge.object)
        }
      }
      if (direction === 'in' || direction === 'both') {
        if (edge.object === id && edge.subject) {
          relatedIds.add(edge.subject)
        }
      }
    }

    // Use batch query instead of N individual get() calls (fixes N+1 pattern)
    return paged(await this.getMany<T>([...relatedIds]), options)
  }

  private matchingEdges(id: string, verb: string | undefined, direction: Direction): Action[] {
    return Array.from(this.actions.values()).filter((a) => {
      if (verb && a.verb !== verb) return false
      if (direction === 'out') return a.subject === id
      if (direction === 'in') return a.object === id
      return a.subject === id || a.object === id
    })
  }

  async edges<T>(
    id: string,
    verb?: string,
    direction: Direction = 'out',
    options?: ListOptions
  ): Promise<Action<T>[]> {
    const validDirection = validateDirection(direction)
    return paged(this.matchingEdges(id, verb, validDirection) as Action<T>[], options)
  }

  // ==================== Batch Operations ====================

  async createMany<T>(noun: string, items: T[]): Promise<Thing<T>[]> {
    if (items.length > MAX_BATCH_SIZE) {
      throw new ValidationError(`Batch size ${items.length} exceeds maximum of ${MAX_BATCH_SIZE}`, [
        { field: 'items', message: `Batch size exceeds maximum of ${MAX_BATCH_SIZE}` },
      ])
    }
    return Promise.all(items.map((item) => this.create(noun, item)))
  }

  async updateMany<T>(updates: Array<{ id: string; data: Partial<T> }>): Promise<Thing<T>[]> {
    if (updates.length > MAX_BATCH_SIZE) {
      throw new ValidationError(
        `Batch size ${updates.length} exceeds maximum of ${MAX_BATCH_SIZE}`,
        [{ field: 'items', message: `Batch size exceeds maximum of ${MAX_BATCH_SIZE}` }]
      )
    }
    return Promise.all(updates.map((u) => this.update(u.id, u.data)))
  }

  async deleteMany(ids: string[]): Promise<boolean[]> {
    if (ids.length > MAX_BATCH_SIZE) {
      throw new ValidationError(`Batch size ${ids.length} exceeds maximum of ${MAX_BATCH_SIZE}`, [
        { field: 'ids', message: `Batch size exceeds maximum of ${MAX_BATCH_SIZE}` },
      ])
    }
    return Promise.all(ids.map((id) => this.delete(id)))
  }

  async performMany<T>(
    actions: Array<{ verb: string; subject?: string; object?: string; data?: T }>
  ): Promise<Action<T>[]> {
    if (actions.length > MAX_BATCH_SIZE) {
      throw new ValidationError(
        `Batch size ${actions.length} exceeds maximum of ${MAX_BATCH_SIZE}`,
        [{ field: 'actions', message: `Batch size exceeds maximum of ${MAX_BATCH_SIZE}` }]
      )
    }
    return Promise.all(actions.map((a) => this.perform(a.verb, a.subject, a.object, a.data)))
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
    after = 0,
    filter?: ExportFilter
  ): Promise<ExportPage<Thing<unknown> | Action<unknown>>> {
    validateExportKind(kind, filter)
    const query = filter?.query?.toLowerCase()
    const records: Map<string, Thing | Action> = kind === 'things' ? this.things : this.actions
    const positions = kind === 'things' ? this.thingPositions : this.actionPositions
    const items: (Thing | Action)[] = []
    let size = 0
    // Both maps keep the order in which records were added
    for (const [id, item] of records) {
      const position = positions.get(id)!
      if (position <= after) continue
      const data = JSON.stringify(item.data)
      if (filter?.noun !== undefined && (item as Thing).noun !== filter.noun) continue
      if (query !== undefined && !data.toLowerCase().includes(query)) continue
      if (filter?.where && !matchingWhere([item as Thing], filter.where).length) continue
      items.push(item)
      size += data?.length ?? 0
      if (items.length === MAX_LIMIT || size >= EXPORT_PAGE_SIZE) return { items, next: position }
    }
    return { items }
  }

  // ==================== Token Strata ====================

  /**
   * Resolve the TokenStratum for a single field on a Noun. Returns
   * `'expression'` (the forgiving default) when the Noun, schema, or
   * field is missing, or when the field has no explicit stratum set.
   */
  stratumOf(nounRef: NounRef, fieldName: string): TokenStratum {
    const noun = this.nouns.get(nounRef)
    const def = noun?.schema?.[fieldName]
    return resolveStratum(def)
  }

  /**
   * List all `composition` fields declared on a Noun, with their variant
   * arrays. Returns `[]` if the Noun has no schema or no composition
   * fields.
   */
  compositionFields(nounRef: NounRef): { field: string; variants: unknown[] }[] {
    const noun = this.nouns.get(nounRef)
    const schema = noun?.schema
    if (!schema) return []
    const out: { field: string; variants: unknown[] }[] = []
    for (const [field, def] of Object.entries(schema)) {
      if (isExtendedFieldDefinition(def) && def.stratum === 'composition') {
        out.push({ field, variants: def.variants ?? [] })
      }
    }
    return out
  }

  /**
   * Mutate a `composition` field on a Thing by picking variant index.
   * The legitimate mutation path for composition fields — bypasses the
   * direct-assignment guard in `update()`.
   *
   * Throws:
   * - `NotFoundError` if the Thing or its Noun is missing
   * - `TokenStratumViolation` if the field is not a composition
   * - `ValidationError` if `variantIdx` is out of range
   */
  async pickComposition(thingRef: ThingRef, fieldName: string, variantIdx: number): Promise<void> {
    const existing = this.things.get(thingRef)
    if (!existing) {
      throw new NotFoundError('Thing', thingRef)
    }
    const noun = this.nouns.get(existing.noun)
    const def = noun?.schema?.[fieldName]
    if (!def || !isExtendedFieldDefinition(def) || def.stratum !== 'composition') {
      throw new TokenStratumViolation(
        `Field '${fieldName}' is not a composition; pickComposition() requires a composition field`,
        fieldName,
        resolveStratum(def)
      )
    }
    const variants = def.variants ?? []
    if (!Number.isInteger(variantIdx) || variantIdx < 0 || variantIdx >= variants.length) {
      throw new ValidationError(
        `variantIdx ${variantIdx} out of range for field '${fieldName}' (${variants.length} variants)`,
        [
          {
            field: fieldName,
            message: `variantIdx must be an integer in [0, ${variants.length})`,
          },
        ]
      )
    }
    const value = variants[variantIdx]
    // Internal sentinel patch — bypasses the composition guard in update()
    const patch: CompositionPickPatch = {
      [COMPOSITION_PICK]: true,
      field: fieldName,
      value,
    }
    await this.update(thingRef, patch as unknown as Partial<Record<string, unknown>>)
  }

  // ==================== Lifecycle ====================

  async close(): Promise<void> {
    this.nouns.clear()
    this.verbs.clear()
    this.things.clear()
    this.actions.clear()
    this.thingPositions.clear()
    this.actionPositions.clear()
  }
}

export function createMemoryProvider(): DigitalObjectsProvider {
  return new MemoryProvider()
}
