/**
 * Reference Resolution Functions
 *
 * Contains forward/backward resolution functions for relationships,
 * context resolution, and entity hydration.
 *
 * @packageDocumentation
 */

import { withoutLogins, type NamedRecord } from './context-text.js'
import type { ParsedField, ParsedEntity, ParsedSchema } from '../types.js'

import type { DBProvider } from './provider.js'
import { markLoader, markReference } from './reference-ids.js'
import { loadEntity, matchedType, lookupReference } from '../dataloader.js'

// =============================================================================
// Context Resolution - Template Variables and $instructions
// =============================================================================

/**
 * Resolve a context path like "task.occupation.industry.name" against an entity
 *
 * This traverses relationships and fetches related entities as needed. Only a
 * field declared as a relation is followed, so any ID format works and a scalar
 * keeps its value even when it matches a record.
 */
export async function resolveContextPath(
  path: string,
  entity: Record<string, unknown>,
  currentTypeName: string,
  schema: ParsedSchema,
  provider: DBProvider
): Promise<unknown> {
  let current: unknown = entity
  let currentType = schema.entities.get(currentTypeName)

  for (const part of path.split('.')) {
    if (current == null || typeof current !== 'object') return undefined

    const record = current as Record<string, unknown>
    const field = currentType?.fields.get(part)
    const relatedType = field?.isRelation ? field.relatedType : undefined
    current = record[part]

    if (relatedType && typeof current === 'string' && current) {
      const types = field?.unionTypes?.length ? field.unionTypes : [relatedType]
      const found = await lookupReference(
        current,
        types,
        matchedType(record, part, types),
        (type, id) => loadEntity(provider, type, id)
      )
      if (found) {
        current = found.row
        currentType = schema.entities.get(found.type)
        continue
      }
    }

    // Pre-fetched entities carry their own type, including those merged under a
    // key that the current entity does not declare.
    const loadedType = (current as Record<string, unknown> | null | undefined)?.['$type']
    const nextType = typeof loadedType === 'string' ? loadedType : relatedType
    currentType = nextType ? schema.entities.get(nextType) : undefined
  }

  return current
}

/** A value for a prompt, without the logins of URLs. A resolved entity is written as its ID. */
function templateText(value: unknown): string {
  // Each by itself, because joined they can look like a URL with a login
  if (Array.isArray(value)) return value.map(templateText).join(',')
  if (value !== null && typeof value === 'object' && '$id' in value) return templateText(value.$id)
  return withoutLogins(String(value ?? ''))
}

/**
 * Resolve template variables in $instructions
 *
 * Template variables use the syntax {path.to.field} where the path
 * can traverse relationships (e.g., {task.occupation.title})
 *
 * @param instructions - The instruction string with template variables
 * @param entity - The current entity data
 * @param typeName - The current entity type name
 * @param schema - The parsed schema
 * @param provider - The database provider for fetching related entities
 * @returns The instructions with all template variables resolved, for a prompt: without the logins of
 *   URLs in the values
 */
export async function resolveInstructions(
  instructions: string,
  entity: Record<string, unknown>,
  typeName: string,
  schema: ParsedSchema,
  provider: DBProvider
): Promise<string> {
  // Substitute in one pass, so text inserted for one variable is never read again
  let resolved = ''
  let end = 0

  for (const match of instructions.matchAll(/\{([^}]+)(\})?/g)) {
    if (!match[2]) break // The text ends first
    const value = await resolveContextPath(match[1]!, entity, typeName, schema, provider)
    resolved += instructions.slice(end, match.index) + templateText(value)
    end = match.index + match[0].length
  }

  return resolved + instructions.slice(end)
}

/**
 * Find the field in the entity that references a given type. One whose only or first type it is comes
 * before one that has it as another type of a union.
 */
function findFieldByRelatedType(
  entityDef: ParsedEntity,
  relatedType: string
): { fieldName: string; field: ParsedField } | undefined {
  const relations = [...entityDef.fields].filter(([, field]) => field.isRelation)
  const [fieldName, field] =
    relations.find(([, { relatedType: first }]) => first === relatedType) ??
    relations.find(([, { unionTypes }]) => unionTypes?.includes(relatedType)) ??
    []
  return fieldName && field ? { fieldName, field } : undefined
}

/**
 * Pre-fetch context dependencies declared in $context using dotted paths
 *
 * The $context field declares explicit context dependencies that should
 * be pre-fetched before generating AI fields. Supports dotted paths like
 * 'Startup.icp.industry' for deeply nested context fetching.
 *
 * Context paths can be:
 * - Simple type names: 'Startup' - finds field that references Startup type
 * - Dotted paths: 'Startup.icp.industry' - traverses relationships
 *
 * @param contextDeps - Array of context dependency paths (e.g., ['Startup', 'Startup.icp.industry'])
 * @param entity - The current entity data
 * @param typeName - The current entity type name
 * @param schema - The parsed schema
 * @param provider - The database provider for fetching related entities
 * @returns Map of context path to fetched entity data
 */
export async function prefetchContextPaths(
  contextDeps: string[],
  entity: Record<string, unknown>,
  typeName: string,
  schema: ParsedSchema,
  provider: DBProvider
): Promise<Map<string, Record<string, unknown>>> {
  const { loaded } = await loadContext(contextDeps, entity, typeName, schema, new Map(), provider)
  return loaded
}

/** The key of a record in `known` */
export const knownKey = (type: string, id: string): string => `${type}:${id}`

/**
 * Follow the paths in $context. `loaded` has each record on the way, and `named` those at the end of
 * a path, which is what $context names. A path can also end in a field of a record.
 *
 * @param known - Records that were read before, by knownKey(). Gets those that are read here.
 * @param provider - Without one, only the known records are found
 */
export async function loadContext(
  contextDeps: string[],
  entity: Record<string, unknown>,
  typeName: string,
  schema: ParsedSchema,
  known: Map<string, Record<string, unknown>>,
  provider?: DBProvider
): Promise<{ loaded: Map<string, Record<string, unknown>>; named: Map<string, NamedRecord> }> {
  const loaded = new Map<string, Record<string, unknown>>()
  const named = new Map<string, NamedRecord>()

  for (const dep of new Set(contextDeps)) {
    const pathParts = dep.split('.')
    let current: { type: string; record: Record<string, unknown> } = {
      type: typeName,
      record: entity,
    }
    let currentPath = ''

    for (const [index, part] of pathParts.entries()) {
      const definition = schema.entities.get(current.type)
      if (!definition) break
      const isLast = index === pathParts.length - 1

      // The name of a field, or else the type that it refers to
      const camelCaseFieldName = part.charAt(0).toLowerCase() + part.slice(1)
      const directField = definition.fields.get(camelCaseFieldName)
      const fieldInfo =
        directField?.isRelation && directField.relatedType
          ? { fieldName: camelCaseFieldName, field: directField }
          : findFieldByRelatedType(definition, part)

      if (!fieldInfo) {
        // A field of a related record. Those of the record itself are for $instructions.
        if (isLast && currentPath && definition.fields.get(part)?.isRelation === false) {
          const before = named.get(currentPath)
          if (!before) named.set(currentPath, { ...current, fields: new Set([part]) })
          else before.fields?.add(part)
        }
        break
      }

      const { fieldName, field } = fieldInfo
      const id = current.record[fieldName]
      if (typeof id !== 'string') break

      // As it is read. Without a stored type only the first one of a union counts, because a record
      // that nobody referred to would go to the model.
      const types = field.unionTypes?.length ? field.unionTypes : [field.relatedType!]
      const type = matchedType(current.record, fieldName, types) ?? types[0]!
      // The path names the type, and this is a record of another one
      if (part !== fieldName && types.includes(part) && type !== part) break
      const key = knownKey(type, id)
      const record = known.get(key) ?? (await provider?.get(type, id))
      if (!record) break
      known.set(key, record)

      currentPath = currentPath ? `${currentPath}.${fieldName}` : fieldName
      loaded.set(currentPath, record)
      current = { type, record }
      if (isLast) named.set(currentPath, current)
    }
  }

  return { loaded, named }
}

/**
 * Pre-fetch context dependencies declared in $context
 *
 * The $context field declares explicit context dependencies that should
 * be pre-fetched before generating AI fields. This ensures all referenced
 * entities are available for template variable resolution.
 *
 * @param contextDeps - Array of context dependency types (e.g., ['Startup', 'ICP'])
 * @param entity - The current entity data
 * @param typeName - The current entity type name
 * @param schema - The parsed schema
 * @param provider - The database provider for fetching related entities
 * @returns Map of context name to fetched entity data
 */
export async function prefetchContext(
  contextDeps: string[],
  entity: Record<string, unknown>,
  typeName: string,
  schema: ParsedSchema,
  provider: DBProvider
): Promise<Map<string, Record<string, unknown>>> {
  // Use the new path-based implementation which handles both simple and dotted paths
  return prefetchContextPaths(contextDeps, entity, typeName, schema, provider)
}

/**
 * Check if a field type is a prompt (contains spaces, slashes, or question marks indicating AI generation).
 * Examples: 'Describe the product', 'low/medium/high', 'What is the severity?'
 */
export function isPromptField(field: ParsedField): boolean {
  return field.type.includes(' ') || field.type.includes('/') || field.type.includes('?')
}

// =============================================================================
// Nested Pending Resolution
// =============================================================================

/**
 * Resolve pending nested relations in generated data
 *
 * When generateEntity encounters nested -> relations, it stores them as
 * _pending_fieldName entries. This function creates those entities and
 * replaces the pending entries with actual IDs.
 */
export async function resolveNestedPending(
  data: Record<string, unknown>,
  entity: ParsedEntity,
  schema: ParsedSchema,
  provider: DBProvider
): Promise<Record<string, unknown>> {
  const resolved = { ...data }

  for (const key of Object.keys(resolved)) {
    if (key.startsWith('_pending_')) {
      const fieldName = key.replace('_pending_', '')
      const pending = resolved[key] as { type: string; data: Record<string, unknown> }
      delete resolved[key]

      // Get the related entity to resolve its nested pending relations too
      const relatedEntity = schema.entities.get(pending.type)
      if (relatedEntity) {
        const resolvedNested = await resolveNestedPending(
          pending.data,
          relatedEntity,
          schema,
          provider
        )
        const created = await provider.create(pending.type, undefined, resolvedNested)
        resolved[fieldName] = entity.fields.get(fieldName)?.isArray
          ? [created['$id']]
          : created['$id']
      }
    }
  }

  return resolved
}

// =============================================================================
// Entity Hydration
// =============================================================================

type Row = Record<string, unknown>
type ArrayItems = 'ids' | 'references'

/** Untyped edges inherit the declared target. A supplied type must match. */
function edgeType(row: Row, types: readonly string[]) {
  const type = row['$type'] ?? types[0]
  return typeof type === 'string' && types.includes(type) ? type : undefined
}

const PAGE_SIZE = 1000

const idOf = (row: Row | undefined) => row && (row['$id'] ?? row['id'])

/** Every record of a type once, without holding all of them unless the last one is reached */
async function* eachRecord(provider: DBProvider, type: string) {
  const seen = new Set<unknown>()
  let first: unknown
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const page = await provider.list(type, { limit: PAGE_SIZE, offset })
    // A provider that ignores the offset sends the same page again
    if (offset > 0 && idOf(page[0]) === first) break
    first = idOf(page[0])
    for (const row of page) {
      if (seen.has(idOf(row))) continue
      seen.add(idOf(row))
      yield row
    }
    if (page.length === PAGE_SIZE) continue
    // One page is a complete answer
    if (offset === 0) return
    break
  }
  // A record deleted between two pages moves a later one to a page that was read already
  for (const row of await provider.list(type)) if (!seen.has(idOf(row))) yield row
}

/**
 * The fields that store the ids of `entity` and name `field` as their back reference. A back
 * reference that the schema spells out holds only the types it declares.
 */
function linksBehind(schema: ParsedSchema, entity: ParsedEntity, field: ParsedField) {
  if (!field.backref) return []
  const isDeclared = (owner: ParsedEntity, name: string) => !owner.schema || name in owner.schema
  const types = field.unionTypes ?? [field.relatedType]
  const links: Array<{ target: ParsedEntity; link: string }> = []
  for (const target of schema.entities.values()) {
    const isType = types.includes(target.name)
    if (!isType && isDeclared(entity, field.name)) continue
    for (const [link, other] of target.fields) {
      const members = other.unionTypes ?? [other.relatedType]
      if (!other.isRelation || !members.includes(entity.name)) continue
      // A field that only stands for the other side stores nothing
      if (other.direction === 'backward' || !isDeclared(target, link)) continue
      if (other.backref === field.name || (isType && link === field.backref)) {
        links.push({ target, link })
      }
    }
  }
  return links
}

/** Whether the ids in a list field of a row have this one, or undefined if it stores no list */
function listHolds(
  row: Row,
  fieldName: string,
  members: string[] | undefined,
  type: string,
  id: string
): boolean | undefined {
  const ids: unknown = row[fieldName]
  if (!Array.isArray(ids)) return undefined
  return ids.some(
    (key, index) =>
      key === id && (!members || (matchedType(row, fieldName, members, index) ?? type) === type)
  )
}

/** The records of `target` that have `id`, a record of `type`, in their field `backref` */
async function inverseRows(
  provider: DBProvider,
  target: ParsedEntity,
  backref: string,
  type: string,
  id: string
) {
  const field = target.fields.get(backref)
  const members = field?.unionTypes
  if (field?.isArray) {
    // Providers cannot filter by an item of a list, so try each record. Without a limit, list()
    // returns them all, and the provider pages as suits it best.
    return (await provider.list(target.name)).filter((row) =>
      listHolds(row, backref, members, type, id)
    )
  }
  const rows = await provider.list(target.name, { where: { [backref]: id } })
  if (!members) return rows

  // Every backref points at the same ID. A legacy row can only resolve to
  // another member if that type precedes this entity in declaration order.
  const recorded = (row: Row) => matchedType(row, backref, members)
  const index = members.indexOf(type)
  if (index < 0) return []
  let fallback = type
  if (index > 0 && rows.some((row) => !recorded(row))) {
    const found = await lookupReference(id, members.slice(0, index), undefined, (candidate, key) =>
      loadEntity(provider, candidate, key)
    )
    if (found) fallback = found.type
  }
  return rows.filter((row) => (recorded(row) ?? fallback) === type)
}

/** Lazy reads and batch projections return the same schema-bound relation rows. */
export function createRelationHydrator(
  schema: ParsedSchema,
  resolveProvider: () => Promise<DBProvider>,
  arrayItems: ArrayItems = 'references'
) {
  return (row: Row, type: string, union: boolean) => {
    const target = schema.entities.get(type)
    if (!target) return null
    const result = hydrateEntity(row, target, schema, resolveProvider, arrayItems)
    if (union || arrayItems === 'ids') result['$matchedType'] = type
    return result
  }
}

/** A promise whose work starts when it is first awaited, so that copying a record reads nothing */
function whenAwaited<T>(load: () => Promise<T>): Promise<T> {
  let result: Promise<T> | undefined
  // catch() and finally() of a promise call then()
  const promise = Object.create(Promise.prototype, {
    then: {
      value: (...handlers: Parameters<Promise<T>['then']>) => (result ??= load()).then(...handlers),
    },
  }) as Promise<T>
  return markLoader(promise)
}

interface RefMeta {
  id: string
  type: string
  load: () => Promise<Row | null>
}

const refMeta = new WeakMap<object, RefMeta>()

// Shared prototype for lazy references — avoids allocating a Proxy and handler object per field
// on every hydrated row. Own enumerable keys remain empty so spreading copies nothing.
const REF_PROTO = {
  then(this: object, resolve: (row: Row | null) => void, reject: (error: unknown) => void) {
    return refMeta.get(this)!.load().then(resolve, reject)
  },
  get $id(): string {
    return refMeta.get(this)!.id
  },
  get $type(): string {
    return refMeta.get(this)!.type
  },
  match(this: object, pattern: RegExp) {
    return refMeta.get(this)!.id.match(pattern)
  },
  valueOf(this: object) {
    return refMeta.get(this)!.id
  },
  toString(this: object) {
    return refMeta.get(this)!.id
  },
  [Symbol.toPrimitive](this: object) {
    return refMeta.get(this)!.id
  },
}

// References behave like IDs until awaited. Keep their implementation details
// off own keys so spreading an entity does not start a read.
function reference(
  id: string,
  type: string,
  stored: string | undefined,
  load: () => Promise<Row | null>
) {
  const ref = Object.create(REF_PROTO) as object
  refMeta.set(ref, { id, type, load })
  return markReference(ref, id, stored)
}

interface ReverseRelatedCapable {
  reverseRelated?(
    toType: string,
    toId: string,
    relation: string,
    fromType?: string
  ): Promise<Row[]>
}

/** Hydrate stored references lazily. DB arrays support awaiting individual
 * entries, while standalone entity operations expose the raw IDs until the
 * whole array is awaited. Both use the same provider and typed lookup. */
export function hydrateEntity(
  data: Row,
  entity: ParsedEntity,
  schema: ParsedSchema,
  resolveProvider: () => Promise<DBProvider>,
  arrayItems: ArrayItems = 'ids'
): Row {
  const hydrated = { ...data }
  const id = (data['$id'] || data['id']) as string
  const hydrateRelated = createRelationHydrator(schema, resolveProvider, arrayItems)

  for (const [name, field] of entity.fields) {
    if (!field.isRelation || !field.relatedType) continue
    const related = schema.entities.get(field.relatedType)
    if (!related) continue
    const backward = field.direction === 'backward'
    const union = field.unionTypes?.length ? field.unionTypes : undefined
    const types = union ?? [related.name]
    const stored = data[name]
    const member = (index?: number) => matchedType(data, name, types, index)

    const lookup = async (provider: DBProvider, key: string, index?: number) => {
      const found = await lookupReference(key, types, member(index), (type, id) =>
        loadEntity(provider, type, id)
      )
      return found ? hydrateRelated(found.row, found.type, !!union) : null
    }

    if (!field.isArray && stored && typeof stored === 'string') {
      let cached: object | undefined
      Object.defineProperty(hydrated, name, {
        enumerable: true,
        configurable: true,
        get: () =>
          (cached ??= reference(stored, member() ?? related.name, member(), async () =>
            lookup(await resolveProvider(), stored)
          )),
      })
      continue
    }

    if (field.isArray && Array.isArray(stored) && (!backward || stored.length)) {
      const load = async () => {
        const provider = await resolveProvider()
        const results = await Promise.all(stored.map((key, i) => lookup(provider, key, i)))
        return results.filter((row) => row !== null)
      }
      if (backward) {
        Object.defineProperty(hydrated, name, {
          enumerable: true,
          configurable: true,
          get: () => markReference(whenAwaited(load), stored),
        })
      } else {
        const entries =
          arrayItems === 'ids'
            ? stored.slice()
            : stored.map((key, i) =>
                reference(key, member(i) ?? related.name, member(i), async () =>
                  lookup(await resolveProvider(), key, i)
                )
              )
        hydrated[name] = Object.assign(entries, {
          $type: related.name,
          $isArrayRelation: true,
          then: (resolve: (rows: Row[]) => void, reject: (error: unknown) => void) =>
            load().then(resolve, reject),
        })
      }
      continue
    }

    // Without stored IDs, only exact inverse links and explicit forward
    // relation lists need a lookup. Fuzzy matches were resolved at creation.
    const find = async () => {
      if (!backward) {
        if (!field.isArray) return null
        const provider = await resolveProvider()
        const found = new Map<string, Row>()
        const add = (row: Row, type: string) => {
          const key = JSON.stringify([type, idOf(row)])
          if (!found.has(key)) found.set(key, hydrateRelated(row, type, !!union)!)
        }
        for (const row of await provider.related(entity.name, id, name)) {
          const type = edgeType(row, types)
          if (type && schema.entities.has(type)) add(row, type)
        }
        // The other side of `author: 'Author.posts'` stores the ids
        for (const { target, link } of linksBehind(schema, entity, field)) {
          const rows = await inverseRows(provider, target, link, entity.name, id)
          for (const row of rows) add(row, target.name)
        }
        return [...found.values()]
      }
      if (union && field.operator === '<~') return field.isArray ? [] : null
      const provider = await resolveProvider()
      const results: Row[] = []
      for (const type of types) {
        const target = schema.entities.get(type)
        if (!target) continue
        const inverse = [...target.fields].filter(
          ([, other]) =>
            other.isRelation &&
            (other.relatedType === entity.name || other.unionTypes?.includes(entity.name)) &&
            other.direction !== 'backward' &&
            other.isArray !== field.isArray
        )
        if (field.isArray) {
          const backref = field.backref || inverse[0]?.[0] || entity.name.toLowerCase()
          const rows = await inverseRows(provider, target, backref, entity.name, id)
          for (const row of rows) results.push(hydrateRelated(row, target.name, !!union)!)
        } else {
          for (const [link, forward] of inverse) {
            const targets = forward.unionTypes ?? [entity.name]
            // Fast path 1: scalar forward field can be looked up directly via where filter.
            if (!forward.isArray) {
              const rows = await inverseRows(provider, target, link, entity.name, id)
              if (rows.length > 0) return hydrateRelated(rows[0]!, target.name, !!union)
              continue
            }
            // Fast path 2: provider supports direct reverse relation lookup (O(1) index query).
            const rev = (provider as ReverseRelatedCapable).reverseRelated
            if (typeof rev === 'function') {
              const candidates = await rev.call(provider, entity.name, id, link, type)
              for (const candidate of candidates) {
                const holds = listHolds(candidate, link, forward.unionTypes, entity.name, id)
                if (holds !== false) {
                  return hydrateRelated(candidate, target.name, !!union)
                }
              }
            }
            // Fallback: providers without reverse lookup (or un-indexed array fields).
            for await (const candidate of eachRecord(provider, type)) {
              // The stored ids count. Relations of an earlier version can be out of date.
              let matches = listHolds(candidate, link, forward.unionTypes, entity.name, id)
              if (matches === undefined) {
                const from = (candidate['$id'] || candidate['id']) as string
                const rows = await provider.related(type, from, link)
                matches = rows.some(
                  (row) =>
                    (row['$id'] || row['id']) === id && edgeType(row, targets) === entity.name
                )
              }
              if (matches) return hydrateRelated(candidate, target.name, !!union)
            }
          }
        }
      }
      return field.isArray ? results : null
    }
    Object.defineProperty(hydrated, name, {
      enumerable: true,
      configurable: true,
      get: () => whenAwaited(find),
    })
  }
  return hydrated
}
