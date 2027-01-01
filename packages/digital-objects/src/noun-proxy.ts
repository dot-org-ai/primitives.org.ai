/**
 * Proxy runtime dispatch for Noun entities
 *
 * Creates a Proxy that intercepts property access to dispatch:
 * - Verb actions (create, qualify) → async execution functions
 * - Verb activities (creating, qualifying) → BEFORE hook registration
 * - Verb events (created, qualified) → AFTER hook registration
 * - Disabled verbs → null
 * - $schema, $name → static schema access
 */

import type {
  NounSchema,
  NounInstance,
  NounEntity,
  NounProvider,
  PipelineableNounProvider,
  BeforeHookHandler,
  AfterHookHandler,
  VerbConjugation,
  EntityEvent,
} from './noun-types.js'
import { deriveVerb } from './linguistic.js'

function deepClone<T>(obj: T): T {
  if (typeof structuredClone === 'function') return structuredClone(obj)
  return JSON.parse(JSON.stringify(obj))
}

// =============================================================================
// ID Generation
// =============================================================================

const SQID_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'

function generateSqid(): string {
  let result = ''
  for (let i = 0; i < 8; i++) {
    result += SQID_CHARS[Math.floor(Math.random() * SQID_CHARS.length)]
  }
  return result
}

function generateEntityId(type: string): string {
  // Use camelCase prefix: Contact → contact_, FeatureFlag → featureFlag_
  const prefix = type.charAt(0).toLowerCase() + type.slice(1)
  return `${prefix}_${generateSqid()}`
}

// =============================================================================
// Tenant Context
// =============================================================================

function getTenantContext(): string {
  // Read HEADLESSLY_TENANT from a Node-style `process.env` if present.
  // We avoid `@types/node` here (the package targets Cloudflare Workers types),
  // so probe `globalThis` defensively rather than referencing the global `process`.
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  const tenant = proc?.env?.['HEADLESSLY_TENANT'] || 'default'
  return `https://headless.ly/~${tenant}`
}

// =============================================================================
// Global Provider
// =============================================================================

/**
 * Either a regular NounProvider or a pipelineable variant.
 * Used internally so callers can supply either kind without forcing
 * `PipelineableNounProvider` to extend `NounProvider` (which would violate
 * variance because `RpcPromise<T>` is `PromiseLike<T>`, not `Promise<T>`).
 */
type AnyNounProvider = NounProvider | PipelineableNounProvider

let globalProvider: AnyNounProvider | undefined
/** Whether the global provider was used since it was set */
let wasUsed = false
let hasWarned = false
const SECOND_STORE =
  'setProvider() got a second store after the first one was used. There is one for the whole process, ' +
  'so a call that still runs with the first store now uses the second. Data of one customer can go to ' +
  'the store of another. If you have several stores, use Noun(name, definition, { provider }) instead. A ' +
  'Durable Object that restarted causes this message too, because its new store looks like another ' +
  'one. To replace the store on purpose, such as in a test, call setProvider(null) first.'

// =============================================================================
// Entity Registry (for $ context in after hooks)
// =============================================================================

let entityRegistry: Record<string, unknown> | undefined

/**
 * Set the global entity registry used as $ context in after hooks.
 * Called by the SDK to inject the allEntities map so that
 * after hooks like `Deal.closed((deal, $) => { $.Subscription.create(...) })`
 * receive the full entity graph as the second argument.
 */
export function setEntityRegistry(registry: Record<string, unknown>): void {
  entityRegistry = registry
}

/**
 * Get the current entity registry
 */
export function getEntityRegistry(): Record<string, unknown> | undefined {
  return entityRegistry
}

// =============================================================================
// Global Event Bus
// =============================================================================

type EventCallback = (event: EntityEvent) => void
const eventBusCallbacks: EventCallback[] = []

/**
 * Emit an entity event to all global subscribers
 */
function emitEvent(event: EntityEvent): void {
  for (const cb of eventBusCallbacks) {
    try {
      cb(event)
    } catch {
      // Subscriber errors must not crash the emitter
    }
  }
}

/**
 * Subscribe to ALL entity events globally.
 * Returns an unsubscribe function.
 */
export function subscribeToEvents(callback: EventCallback): () => void {
  eventBusCallbacks.push(callback)
  return () => {
    const idx = eventBusCallbacks.indexOf(callback)
    if (idx !== -1) eventBusCallbacks.splice(idx, 1)
  }
}

/**
 * Clear all global event bus subscribers (for testing)
 */
export function clearEventBus(): void {
  eventBusCallbacks.length = 0
}

// Scoped provider support for multi-tenant
let providerFactory: ((context?: string) => AnyNounProvider) | undefined

/**
 * Set the global NounProvider, used by every Noun that got no `provider` of its own.
 *
 * There is one for the whole process, and the last call wins, also for a Noun made before. If one
 * process serves several customers, do not call this: a call then writes to the store of another.
 * Make the Nouns of each customer with their own provider instead:
 *
 * ```ts
 * const nounsFor = (provider: NounProvider) => ({
 *   Deal: Noun('Deal', { title: 'string' }, { provider }),
 * })
 * ```
 *
 * It warns once, when it gets a second store after the first was used. A Durable Object that restarts
 * also brings a new store, which looks the same from here. To replace the store on purpose, such as
 * in a test, pass null first.
 */
export function setProvider(provider: AnyNounProvider | null): void {
  if (provider === globalProvider) return
  if (provider && globalProvider && wasUsed && !hasWarned) {
    hasWarned = true
    console.warn(`[digital-objects] ${SECOND_STORE}`)
  }
  globalProvider = provider ?? undefined
  wasUsed = false
}

/**
 * Set a factory that gives the global provider, in place of setProvider().
 *
 * It does not separate customers. There is one factory for the whole process, and getProvider()
 * calls it without a context, so it cannot know whose call it is. For several customers, give each
 * Noun its own `provider`, as shown at setProvider().
 */
export function setProviderFactory(factory: (context?: string) => AnyNounProvider): void {
  providerFactory = factory
}

/**
 * Clear the provider factory
 */
export function clearProviderFactory(): void {
  providerFactory = undefined
}

/**
 * Get the current global NounProvider.
 * Throws if no provider has been configured via setProvider().
 */
export function getProvider(): AnyNounProvider {
  if (providerFactory) {
    return providerFactory()
  }
  if (!globalProvider) {
    throw new Error('No NounProvider configured. Call setProvider() before using entities.')
  }
  wasUsed = true
  return globalProvider
}

/**
 * Check if the current provider supports promise pipelining
 */
function isPipelineable(provider: AnyNounProvider): provider is PipelineableNounProvider {
  return 'pipelineable' in provider && (provider as PipelineableNounProvider).pipelineable === true
}

// =============================================================================
// MongoDB-style filter matching
// =============================================================================

/**
 * Check if an operator object contains MongoDB-style query operators.
 * Operator keys start with '$' (e.g. $gt, $gte, $lt, $lte, $in, $nin, $exists, $regex).
 */
function isOperatorObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).some((k) => k.startsWith('$'))
  )
}

/**
 * Match a single field value against a filter value.
 * Supports both exact equality and MongoDB-style operators:
 * $gt, $gte, $lt, $lte, $in, $nin, $exists, $regex, $eq, $ne
 */
function matchFilterValue(fieldValue: unknown, filterValue: unknown): boolean {
  if (isOperatorObject(filterValue)) {
    for (const [op, opVal] of Object.entries(filterValue)) {
      switch (op) {
        case '$eq':
          if (fieldValue !== opVal) return false
          break
        case '$ne':
          if (fieldValue === opVal) return false
          break
        case '$gt':
          if (typeof fieldValue !== 'number' || typeof opVal !== 'number' || fieldValue <= opVal)
            return false
          break
        case '$gte':
          if (typeof fieldValue !== 'number' || typeof opVal !== 'number' || fieldValue < opVal)
            return false
          break
        case '$lt':
          if (typeof fieldValue !== 'number' || typeof opVal !== 'number' || fieldValue >= opVal)
            return false
          break
        case '$lte':
          if (typeof fieldValue !== 'number' || typeof opVal !== 'number' || fieldValue > opVal)
            return false
          break
        case '$in':
          if (!Array.isArray(opVal) || !opVal.includes(fieldValue)) return false
          break
        case '$nin':
          if (!Array.isArray(opVal) || opVal.includes(fieldValue)) return false
          break
        case '$exists':
          if (opVal && fieldValue === undefined) return false
          if (!opVal && fieldValue !== undefined) return false
          break
        case '$regex': {
          const re = opVal instanceof RegExp ? opVal : new RegExp(opVal as string)
          if (typeof fieldValue !== 'string' || !re.test(fieldValue)) return false
          break
        }
        default:
          // Unknown operator — treat as non-match
          return false
      }
    }
    return true
  }
  return fieldValue === filterValue
}

/**
 * Match an instance against a where clause, supporting $and/$or top-level operators.
 */
function matchWhere(instance: NounInstance, where: Record<string, unknown>): boolean {
  for (const [key, value] of Object.entries(where)) {
    if (key === '$and') {
      const conditions = value as Record<string, unknown>[]
      if (!conditions.every((cond) => matchWhere(instance, cond))) return false
      continue
    }
    if (key === '$or') {
      const conditions = value as Record<string, unknown>[]
      if (!conditions.some((cond) => matchWhere(instance, cond))) return false
      continue
    }
    if (!matchFilterValue(instance[key], value)) return false
  }
  return true
}

// =============================================================================
// MemoryNounProvider — default in-process provider
// =============================================================================

export class MemoryNounProvider implements NounProvider {
  private store = new Map<string, NounInstance>()
  private eventLogByEntity = new Map<string, EntityEvent[]>()
  private static readonly MAX_EVENTS_PER_ENTITY = 1000

  private recordEvent(event: EntityEvent): void {
    let entityEvents = this.eventLogByEntity.get(event.entityId)
    if (!entityEvents) {
      entityEvents = []
      this.eventLogByEntity.set(event.entityId, entityEvents)
    }
    entityEvents.push(event)
    // Cap per-entity log
    if (entityEvents.length > MemoryNounProvider.MAX_EVENTS_PER_ENTITY) {
      entityEvents.shift()
    }
    emitEvent(event)
  }

  async create(type: string, data: Record<string, unknown>): Promise<NounInstance> {
    const now = new Date().toISOString()
    const instance: NounInstance = {
      $id: generateEntityId(type),
      $type: type,
      $context: getTenantContext(),
      $version: 1,
      $createdAt: now,
      $updatedAt: now,
      ...data,
    }
    this.store.set(instance.$id, instance)
    const event: EntityEvent = {
      type,
      action: 'created',
      entityId: instance.$id,
      data: deepClone(instance),
      previousData: null,
      timestamp: now,
      version: 1,
    }
    this.recordEvent(event)
    return instance
  }

  async get(type: string, id: string): Promise<NounInstance | null> {
    const instance = this.store.get(id)
    if (!instance || instance.$type !== type) return null
    return instance
  }

  async find(type: string, where?: Record<string, unknown>): Promise<NounInstance[]> {
    const context = getTenantContext()
    const results: NounInstance[] = []
    for (const instance of this.store.values()) {
      if (instance.$type !== type) continue
      if (instance.$context !== context) continue
      if (where && !matchWhere(instance, where)) continue
      results.push(instance)
    }
    return results
  }

  async findOne(type: string, where?: Record<string, unknown>): Promise<NounInstance | null> {
    const results = await this.find(type, where)
    return results[0] ?? null
  }

  async count(type: string, where?: Record<string, unknown>): Promise<number> {
    const results = await this.find(type, where)
    return results.length
  }

  async update(type: string, id: string, data: Record<string, unknown>): Promise<NounInstance> {
    const existing = this.store.get(id)
    if (!existing || existing.$type !== type) {
      throw new Error(`${type} not found: ${id}`)
    }
    const previousData = deepClone(existing)
    const updated: NounInstance = {
      ...existing,
      ...data,
      $id: existing.$id,
      $type: existing.$type,
      $context: existing.$context,
      $version: existing.$version + 1,
      $createdAt: existing.$createdAt,
      $updatedAt: new Date().toISOString(),
    }
    this.store.set(id, updated)
    const event: EntityEvent = {
      type,
      action: 'updated',
      entityId: id,
      data: deepClone(updated),
      previousData,
      timestamp: updated.$updatedAt,
      version: updated.$version,
    }
    this.recordEvent(event)
    return updated
  }

  async delete(type: string, id: string): Promise<boolean> {
    const existing = this.store.get(id)
    if (!existing || existing.$type !== type) return false
    const previousData = deepClone(existing)
    const result = this.store.delete(id)
    if (result) {
      const event: EntityEvent = {
        type,
        action: 'deleted',
        entityId: id,
        data: null,
        previousData,
        timestamp: new Date().toISOString(),
        version: existing.$version,
      }
      this.recordEvent(event)
    }
    return result
  }

  async perform(
    type: string,
    verb: string,
    id: string,
    data?: Record<string, unknown>
  ): Promise<NounInstance> {
    const existing = this.store.get(id)
    if (!existing || existing.$type !== type) {
      throw new Error(`${type} not found: ${id}`)
    }
    if (data) {
      const previousData = deepClone(existing)
      const updated: NounInstance = {
        ...existing,
        ...data,
        $id: existing.$id,
        $type: existing.$type,
        $context: existing.$context,
        $version: existing.$version + 1,
        $createdAt: existing.$createdAt,
        $updatedAt: new Date().toISOString(),
      }
      this.store.set(id, updated)
      const event: EntityEvent = {
        type,
        action: 'performed',
        verb,
        entityId: id,
        data: deepClone(updated),
        previousData,
        timestamp: updated.$updatedAt,
        version: updated.$version,
      }
      this.recordEvent(event)
      return updated
    }
    return existing
  }

  async rollback(type: string, id: string, toVersion: number): Promise<NounInstance> {
    const existing = this.store.get(id)
    if (!existing || existing.$type !== type) {
      throw new Error(`${type} not found: ${id}`)
    }
    // Find the event at the target version (per-entity lookup)
    const entityEvents = this.eventLogByEntity.get(id) ?? []
    const targetEvent = entityEvents.find((e) => e.version === toVersion && e.data !== null)
    if (!targetEvent || !targetEvent.data) {
      throw new Error(`Version ${toVersion} not found for ${type}: ${id}`)
    }
    // Create a new version with the old state (not rewriting history)
    const previousData = deepClone(existing)
    const snapshot = targetEvent.data
    const restored: NounInstance = {
      ...snapshot,
      $id: existing.$id,
      $type: existing.$type,
      $context: existing.$context,
      $version: existing.$version + 1,
      $createdAt: existing.$createdAt,
      $updatedAt: new Date().toISOString(),
    }
    this.store.set(id, restored)
    const event: EntityEvent = {
      type,
      action: 'rolled_back',
      entityId: id,
      data: deepClone(restored),
      previousData,
      timestamp: restored.$updatedAt,
      version: restored.$version,
    }
    this.recordEvent(event)
    return restored
  }

  /**
   * Get all events for an entity (for debugging/testing)
   */
  getEvents(entityId?: string): EntityEvent[] {
    if (entityId) {
      return [...(this.eventLogByEntity.get(entityId) ?? [])]
    }
    const all: EntityEvent[] = []
    for (const events of this.eventLogByEntity.values()) {
      all.push(...events)
    }
    return all
  }

  /**
   * Clear all data (for testing)
   */
  clear(): void {
    this.store.clear()
    this.eventLogByEntity.clear()
  }
}

// =============================================================================
// Proxy Creation
// =============================================================================

/**
 * Build lookup maps for fast verb resolution from the schema
 */
function buildVerbLookups(schema: NounSchema): {
  actionMap: Map<string, VerbConjugation>
  activityMap: Map<string, VerbConjugation>
  eventMap: Map<string, VerbConjugation>
} {
  const actionMap = new Map<string, VerbConjugation>()
  const activityMap = new Map<string, VerbConjugation>()
  const eventMap = new Map<string, VerbConjugation>()

  for (const [_name, conj] of schema.verbs) {
    actionMap.set(conj.action, conj)
    activityMap.set(conj.activity, conj)
    eventMap.set(conj.event, conj)
  }

  return { actionMap, activityMap, eventMap }
}

/**
 * Resolve the state transition data for a custom verb.
 *
 * Verb declarations like `qualify: 'Qualified'` define a target state value.
 * This function determines which entity field to set that value on.
 *
 * Resolution order:
 * 1. Exact enum match — find an enum field that contains the target value
 * 2. Entity awareness — if entity has `stage`/`status`/`state` fields, use the first match
 * 3. Schema convention — fall back to `stage` or `status` fields defined in the schema
 *
 * Returns { fieldName: targetValue } or empty object if not resolvable.
 */
function resolveVerbTransition(
  schema: NounSchema,
  verb: string,
  entity?: NounInstance
): Record<string, unknown> {
  const rawValue = schema.raw[verb]
  if (typeof rawValue !== 'string') return {}

  // rawValue is the PascalCase target (e.g., 'Qualified', 'Closed', 'Paused')
  const target = rawValue

  // Strategy 1: Find an enum field that explicitly contains this target value
  for (const [fieldName, fieldDef] of schema.fields) {
    if (fieldDef.kind === 'enum' && fieldDef.enumValues) {
      if (fieldDef.enumValues.includes(target)) {
        return { [fieldName]: target }
      }
    }
  }

  // Strategy 2: Entity awareness — check the actual entity data for convention fields
  // This handles the case where entities are created with fields not in the schema
  if (entity) {
    const conventionFields = ['stage', 'status', 'state']
    for (const field of conventionFields) {
      if (field in entity && entity[field] !== undefined) {
        return { [field]: target }
      }
    }
  }

  // Strategy 3: Schema convention — fall back to schema-defined convention fields
  const conventionFields = ['stage', 'status', 'state']
  for (const field of conventionFields) {
    if (schema.fields.has(field)) {
      return { [field]: target }
    }
  }

  return {}
}

/**
 * Check whether any hooks are registered for a given verb form.
 * When no hooks exist and the provider is pipelineable, we can skip
 * the async wrapper entirely and return the pipelineable result directly.
 */
function hasHooks(
  beforeHooks: Map<string, BeforeHookHandler[]>,
  afterHooks: Map<string, AfterHookHandler[]>,
  verb: VerbConjugation
): boolean {
  const bHooks = beforeHooks.get(verb.activity)
  const aHooks = afterHooks.get(verb.event)
  return (bHooks !== undefined && bHooks.length > 0) || (aHooks !== undefined && aHooks.length > 0)
}

/**
 * Create the Noun entity proxy
 *
 * The proxy intercepts property access to provide:
 * - Verb action methods: create(), qualify(), close()
 * - BEFORE hooks: creating(), qualifying(), closing()
 * - AFTER hooks: created(), qualified(), closed()
 * - Disabled verbs: null
 * - Read methods: get(), find()
 * - Schema access: $schema, $name
 *
 * When a PipelineableNounProvider is active and no hooks are registered,
 * methods return the RpcPromise directly — enabling promise pipelining
 * (single round-trip for dependent operation chains).
 *
 * @param schema - The parsed NounSchema
 * @param scopedProvider - Optional provider override for multi-tenant scoped usage
 */
export function createNounProxy(schema: NounSchema, scopedProvider?: AnyNounProvider): NounEntity {
  const { actionMap, activityMap, eventMap } = buildVerbLookups(schema)
  const beforeHooks = new Map<string, BeforeHookHandler[]>()
  const afterHooks = new Map<string, AfterHookHandler[]>()

  /**
   * Resolve the provider for this Noun proxy.
   * Priority: scoped provider (per-Noun) > global provider
   */
  function resolveProvider(): AnyNounProvider {
    return scopedProvider ?? getProvider()
  }

  const handler: ProxyHandler<Record<string, unknown>> = {
    get(_target, prop) {
      if (typeof prop === 'symbol') return undefined

      // Static schema access
      if (prop === '$schema') return schema
      if (prop === '$name') return schema.name

      // Check for disabled verbs
      if (schema.disabledVerbs.has(prop)) return null

      // Read verbs (always available) — always passthrough pipelineable results
      if (prop === 'get') {
        return (id: string, options?: { include?: string[]; populate?: string[] }) => {
          // Normalize: accept either `include` or `populate` and forward as `include`.
          // Build the options object conditionally to honour `exactOptionalPropertyTypes`.
          let normalizedOptions: { include?: string[]; populate?: string[] } | undefined
          if (options) {
            const include = options.include ?? options.populate
            normalizedOptions = {}
            if (include !== undefined) normalizedOptions.include = include
            if (options.populate !== undefined) normalizedOptions.populate = options.populate
          }
          return resolveProvider().get(schema.name, id, normalizedOptions)
        }
      }
      if (prop === 'find') {
        return (where?: Record<string, unknown>) => {
          return resolveProvider().find(schema.name, where)
        }
      }
      if (prop === 'findOne') {
        return (where?: Record<string, unknown>) => {
          return resolveProvider().findOne(schema.name, where)
        }
      }
      if (prop === 'count') {
        return async (where?: Record<string, unknown>): Promise<number> => {
          const provider = resolveProvider()
          if (provider.count) {
            return provider.count(schema.name, where)
          }
          // Fallback: use find and count results
          const results = await provider.find(schema.name, where)
          return results.length
        }
      }

      // Rollback to a previous version
      if (prop === 'rollback') {
        return (id: string, toVersion: number) => {
          return resolveProvider().rollback(schema.name, id, toVersion)
        }
      }

      // Watch an entity for changes
      if (prop === 'watch') {
        return (id: string, callback: (instance: NounInstance) => void): (() => void) => {
          const handler = (event: EntityEvent) => {
            if (event.entityId === id && event.data) {
              callback(event.data)
            }
          }
          return subscribeToEvents(handler)
        }
      }

      // Verb action (create, update, delete, qualify, close, ...)
      const actionVerb = actionMap.get(prop)
      if (actionVerb) {
        if (prop === 'create') {
          return (data: Record<string, unknown>) => {
            const provider = resolveProvider()

            // Fast path: no hooks + pipelineable → return RpcPromise directly
            if (isPipelineable(provider) && !hasHooks(beforeHooks, afterHooks, actionVerb)) {
              return provider.create(schema.name, data)
            }

            // Standard path: run hooks sequentially
            return (async () => {
              let processedData = { ...data }

              // Run BEFORE hooks
              const hooks = beforeHooks.get(actionVerb.activity)
              if (hooks) {
                for (const hook of hooks) {
                  const result = await hook(processedData)
                  if (result && typeof result === 'object') {
                    processedData = result as Record<string, unknown>
                  }
                }
              }

              const instance = await provider.create(schema.name, processedData)

              // Run AFTER hooks
              const aHooks = afterHooks.get(actionVerb.event)
              if (aHooks) {
                for (const hook of aHooks) {
                  await hook(instance, entityRegistry)
                }
              }

              return instance
            })()
          }
        }

        if (prop === 'update') {
          return (id: string, data: Record<string, unknown>) => {
            const provider = resolveProvider()

            // Fast path: no hooks + pipelineable → return RpcPromise directly
            if (isPipelineable(provider) && !hasHooks(beforeHooks, afterHooks, actionVerb)) {
              return provider.update(schema.name, id, data)
            }

            return (async () => {
              let processedData = { ...data }

              const hooks = beforeHooks.get(actionVerb.activity)
              if (hooks) {
                for (const hook of hooks) {
                  const result = await hook(processedData)
                  if (result && typeof result === 'object') {
                    processedData = result as Record<string, unknown>
                  }
                }
              }

              const instance = await provider.update(schema.name, id, processedData)

              const aHooks = afterHooks.get(actionVerb.event)
              if (aHooks) {
                for (const hook of aHooks) {
                  await hook(instance, entityRegistry)
                }
              }

              return instance
            })()
          }
        }

        if (prop === 'delete') {
          return (id: string) => {
            const provider = resolveProvider()

            // Fast path: no hooks + pipelineable → return RpcPromise directly
            if (isPipelineable(provider) && !hasHooks(beforeHooks, afterHooks, actionVerb)) {
              return provider.delete(schema.name, id)
            }

            return (async () => {
              const hooks = beforeHooks.get(actionVerb.activity)
              if (hooks) {
                for (const hook of hooks) {
                  await hook({ $id: id })
                }
              }

              const result = await provider.delete(schema.name, id)

              const aHooks = afterHooks.get(actionVerb.event)
              if (aHooks) {
                for (const hook of aHooks) {
                  await hook(
                    {
                      $id: id,
                      $type: schema.name,
                      $context: '',
                      $version: 0,
                      $createdAt: '',
                      $updatedAt: '',
                    },
                    entityRegistry
                  )
                }
              }

              return result
            })()
          }
        }

        // Custom verb (qualify, close, pause, cancel, reactivate, ...)
        return (
          idOrData?: string | Record<string, unknown>,
          maybeData?: Record<string, unknown>
        ) => {
          // Support both: Contact.qualify(id) and Contact.qualify(id, data)
          const id = typeof idOrData === 'string' ? idOrData : undefined
          const data = typeof idOrData === 'object' ? idOrData : maybeData
          const provider = resolveProvider()

          // Fast path: pipelineable, no hooks, has an ID → pass-through perform
          if (id && isPipelineable(provider) && !hasHooks(beforeHooks, afterHooks, actionVerb)) {
            const transition = resolveVerbTransition(schema, prop)
            const mergedData = { ...transition, ...data }
            return provider.perform(
              schema.name,
              prop,
              id,
              Object.keys(mergedData).length > 0 ? mergedData : undefined
            )
          }

          return (async () => {
            const hooks = beforeHooks.get(actionVerb.activity)
            if (hooks) {
              for (const hook of hooks) {
                await hook(data ?? {})
              }
            }

            // Get current entity state for data-aware verb resolution
            let currentEntity: NounInstance | undefined
            if (id) {
              const existing = await provider.get(schema.name, id)
              if (existing) currentEntity = existing
            }

            // Resolve state transition from verb declaration (e.g., qualify -> { stage: 'Qualified' })
            const transition = resolveVerbTransition(schema, prop, currentEntity)
            const mergedData = { ...transition, ...data }

            let instance: NounInstance
            if (id) {
              instance = await provider.perform(
                schema.name,
                prop,
                id,
                Object.keys(mergedData).length > 0 ? mergedData : undefined
              )
            } else {
              // If no ID, treat data as the operation payload
              instance = await provider.create(schema.name, mergedData)
            }

            const aHooks = afterHooks.get(actionVerb.event)
            if (aHooks) {
              for (const hook of aHooks) {
                await hook(instance, entityRegistry)
              }
            }

            return instance
          })()
        }
      }

      // BEFORE hook registration (creating, qualifying, closing, ...)
      const activityVerb = activityMap.get(prop)
      if (activityVerb) {
        return (hookHandler: BeforeHookHandler) => {
          const existing = beforeHooks.get(prop) ?? []
          existing.push(hookHandler)
          beforeHooks.set(prop, existing)
          // Return unsubscribe function
          return () => {
            const hooks = beforeHooks.get(prop)
            if (hooks) {
              const idx = hooks.indexOf(hookHandler)
              if (idx !== -1) hooks.splice(idx, 1)
            }
          }
        }
      }

      // AFTER hook registration (created, qualified, closed, ...)
      const eventVerb = eventMap.get(prop)
      if (eventVerb) {
        return (hookHandler: AfterHookHandler) => {
          const existing = afterHooks.get(prop) ?? []
          existing.push(hookHandler)
          afterHooks.set(prop, existing)
          // Return unsubscribe function
          return () => {
            const hooks = afterHooks.get(prop)
            if (hooks) {
              const idx = hooks.indexOf(hookHandler)
              if (idx !== -1) hooks.splice(idx, 1)
            }
          }
        }
      }

      // Check if it's a disabled verb's activity or event form
      for (const disabledVerb of schema.disabledVerbs) {
        const derived = deriveVerb(disabledVerb)
        if (prop === derived.activity || prop === derived.event) {
          return null
        }
      }

      return undefined
    },
  }

  // The handler is typed against `Record<string, unknown>` (an open shape) since
  // the proxy synthesises NounEntity behaviour at runtime from the schema.
  // Cast at the boundary so callers see the typed `NounEntity` interface.
  return new Proxy({}, handler) as NounEntity
}

/**
 * Create a factory that keeps one NounProvider for each tenant context URL.
 *
 * For several customers, call it with the URL of the customer and pass the result as the `provider`
 * of Noun(). With setProviderFactory() it gets no URL, and always uses the tenant in the
 * environment variable HEADLESSLY_TENANT, or `default`.
 *
 * @param createProvider - Factory that creates a NounProvider for a given context URL
 * @returns A provider factory suitable for setProviderFactory()
 */
export function createScopedProvider(
  createProvider: (contextUrl: string) => AnyNounProvider
): (context?: string) => AnyNounProvider {
  const cache = new Map<string, AnyNounProvider>()
  return (context?: string) => {
    const url = context ?? getTenantContext()
    let provider = cache.get(url)
    if (!provider) {
      provider = createProvider(url)
      cache.set(url, provider)
    }
    return provider
  }
}
