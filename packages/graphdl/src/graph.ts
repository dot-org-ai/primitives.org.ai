/**
 * Graph DSL Function
 *
 * Provides the main Graph() function for defining entity graphs with
 * type mappings, relationships, and MDXLD conventions.
 *
 * @packageDocumentation
 */

import type { GraphInput, ParsedGraph, ParsedEntity, ParsedField, PrimitiveType } from './types.js'
import { parseOperator } from './relationship.js'

// =============================================================================
// Constants
// =============================================================================

import { PRIMITIVE_TYPES } from './dependency-graph.js'

/**
 * Type aliases that resolve to canonical primitive type names.
 *
 * These allow shorthand or alternate spellings to be used in schema
 * definitions while normalizing to a single canonical type internally.
 *
 * | Alias  | Resolves To |
 * |--------|-------------|
 * | `bool` | `boolean`   |
 */
export const TYPE_ALIASES: Record<string, string> = {
  bool: 'boolean',
}

/**
 * Parametric types that accept parameters in parentheses.
 *
 * | Type | Parameters | Example |
 * |------|------------|---------|
 * | `decimal` | precision, scale | `decimal(10,2)` |
 * | `varchar` | length | `varchar(255)` |
 * | `char` | length | `char(10)` |
 * | `fixed` | length | `fixed(256)` |
 */
export const PARAMETRIC_TYPES = new Set(['decimal', 'varchar', 'char', 'fixed'])

/**
 * Generic types that accept type parameters in angle brackets.
 *
 * | Type | Parameters | Example |
 * |------|------------|---------|
 * | `map` | key type, value type | `map<string, int>` |
 * | `struct` | struct name | `struct<Address>` |
 * | `enum` | enum name | `enum<Status>` |
 * | `ref` | reference target | `ref<Post>` |
 * | `list` | element type | `list<string>` |
 */
export const GENERIC_TYPES = new Set(['map', 'struct', 'enum', 'ref', 'list'])

/**
 * Split generic type parameters respecting nested angle brackets.
 *
 * For example, `"string, list<int>"` splits to `["string", "list<int>"]`
 * rather than splitting inside the nested `<>`.
 *
 * @param content - The content inside the top-level angle brackets
 * @returns Array of parameter strings, trimmed
 */
export function splitGenericParams(content: string): string[] {
  const params: string[] = []
  let depth = 0
  let current = ''

  for (const char of content) {
    if (char === '<') {
      depth++
      current += char
    } else if (char === '>') {
      depth--
      current += char
    } else if (char === ',' && depth === 0) {
      params.push(current.trim())
      current = ''
    } else {
      current += char
    }
  }

  if (current.trim()) {
    params.push(current.trim())
  }

  return params
}

/**
 * Check if a type string represents a primitive type
 */
function isPrimitiveType(type: string): type is PrimitiveType {
  return PRIMITIVE_TYPES.has(type)
}

/**
 * Parse a default value string into its typed representation.
 *
 * Handles:
 * - Quoted strings: `"active"` or `'active'` -> `"active"`
 * - Numbers: `42`, `3.14`, `-1` -> number
 * - Booleans: `true`, `false` -> boolean
 * - Null: `null` -> null
 * - Empty object: `{}` -> {}
 * - Empty array: `[]` -> []
 * - Function calls: `now()`, `gen_random_uuid()` -> { function: "name" }
 *
 * @param value - The raw default value string
 * @returns The parsed default value
 */
export function parseDefaultValue(value: string): unknown {
  const trimmed = value.trim()

  // Null
  if (trimmed === 'null') return null

  // Boolean
  if (trimmed === 'true') return true
  if (trimmed === 'false') return false

  // Empty object
  if (trimmed === '{}') return {}

  // Empty array
  if (trimmed === '[]') return []

  // Function call: name()
  const funcMatch = trimmed.match(/^(\w+)\(\)$/)
  if (funcMatch) {
    return { function: funcMatch[1] }
  }

  // Quoted string (double or single quotes)
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1)
  }

  // Number
  const num = Number(trimmed)
  if (!isNaN(num) && trimmed !== '') {
    return num
  }

  // Fallback: return as string
  return trimmed
}

// =============================================================================
// Field Parsing
// =============================================================================

type NounOptions = { profile: 'noun@1' }
type NounInput = Record<string, string | Record<string, unknown>>

/** Where a noun@1 field is declared, for errors and for names shared with a primitive. */
interface NounContext {
  path: string
  nouns: NounInput
}

/**
 * Noun documents may spell primitive names as Text, Bool, Decimal(10,2) or List<Text>.
 * A bare name that matches a declared Noun is still a link to that Noun.
 */
function nounType(type: string, nouns: NounInput): string {
  if (Object.hasOwn(nouns, type)) return type
  const [, name = '', rest = ''] = /^(\w+)([(<].*)?$/.exec(type) ?? []
  const base = name.toLowerCase()
  if (rest) {
    const accepts = rest.startsWith('<') ? GENERIC_TYPES : PARAMETRIC_TYPES
    return accepts.has(base) ? base + rest : type
  }
  return isPrimitiveType(base) || Object.hasOwn(TYPE_ALIASES, base) ? base : type
}

/**
 * Read the explicit reference form as data. An identifier containing a dot is
 * still the complete reference, not a GraphDL back-reference expression.
 */
function parseNounField(name: string, value: unknown, context: NounContext): ParsedField {
  const { path } = context
  if (Array.isArray(value)) {
    if (value.length !== 1 || typeof value[0] !== 'string') {
      throw new TypeError(`${path}: expected one field type in the array`)
    }
    return { ...parseNounField(name, value[0], context), isArray: true }
  }

  if (typeof value === 'string' && value.trim()) {
    return parseField(name, value.trim(), context)
  }

  if (!value || typeof value !== 'object' || !Object.hasOwn(value, 'ref')) {
    throw new TypeError(`${path}: expected a field type or a reference`)
  }
  const { ref, required, array } = value as Record<string, unknown>
  if (
    typeof ref !== 'string' ||
    !ref.trim() ||
    (required !== undefined && typeof required !== 'boolean') ||
    (array !== undefined && typeof array !== 'boolean') ||
    Object.keys(value).some((key) => !['ref', 'required', 'array'].includes(key))
  ) {
    throw new TypeError(`${path}: expected { ref: string, required?: boolean, array?: boolean }`)
  }
  return {
    name,
    type: ref,
    relatedType: ref,
    isRelation: true,
    operator: '->',
    direction: 'forward',
    matchMode: 'exact',
    isOptional: required === false,
    isArray: array === true,
    ...(required === true && { isRequired: true }),
  }
}

const LINE_END = /[\n\r\u2028\u2029]/

/**
 * Splits `type = value` at the first `=` that has a type before it and a value after it, each on one line.
 * Not with one pattern, because that would try each way to divide a long run of blanks.
 */
function splitDefault(text: string): { typePart: string; valuePart: string } | undefined {
  // The value starts after the last line break, with only blanks between the `=` and that
  let first = text.length
  while (first > 0 && !LINE_END.test(text[first - 1]!)) first--
  first = text.slice(0, first).trimEnd().length
  const at = text.indexOf('=', Math.max(1, first - 1))
  if (at < 0) return undefined
  const typePart = text.slice(0, at).trimEnd() || text[0]!
  const valuePart = text.slice(at + 1).trimStart() || text.slice(at + 1).slice(-1)
  if (!valuePart || LINE_END.test(typePart) || LINE_END.test(valuePart)) return undefined
  return { typePart, valuePart }
}

/** Whether `##` is among the marks at the end of a type, such as `string##!` */
function hasUniqueMark(type: string): boolean {
  let start = type.length
  while (start > 0) {
    if ('!?#'.includes(type[start - 1]!)) start--
    else if (type.startsWith('[]', start - 2)) start -= 2
    else break
  }
  return type.includes('##', start)
}

/**
 * Parse a single field definition into a ParsedField
 */
function parseField(name: string, definition: string | [string], noun?: NounContext): ParsedField {
  // Handle array literal syntax: ['->Author.posts']
  if (Array.isArray(definition)) {
    const inner = parseField(name, definition[0])
    return { ...inner, isArray: true }
  }

  let type = definition

  // Parse default value: 'type = value' syntax
  // Must be done BEFORE operator parsing since '=' could appear in prompts
  let defaultValue: unknown | undefined
  let defaultText = ''
  let hasDefault = false
  const defaultMatch = splitDefault(type)
  if (defaultMatch) {
    const { typePart, valuePart } = defaultMatch
    // Only treat as default if the type part doesn't contain relationship operators
    if (
      typePart &&
      valuePart &&
      !typePart.includes('->') &&
      !typePart.includes('~>') &&
      !typePart.includes('<-') &&
      !typePart.includes('<~')
    ) {
      type = typePart.trim()
      defaultText = valuePart.trim()
      defaultValue = parseDefaultValue(valuePart)
      hasDefault = true
    }
  }

  // Try to parse as a relationship operator first
  const operatorResult = parseOperator(type)
  if (operatorResult) {
    const result: ParsedField = {
      name,
      type: operatorResult.targetType,
      isArray: operatorResult.isArray ?? false,
      isOptional: operatorResult.isOptional ?? false,
      isRelation: true,
      relatedType: operatorResult.targetType,
      operator: operatorResult.operator,
      direction: operatorResult.direction,
      matchMode: operatorResult.matchMode,
    }
    if (operatorResult.backref !== undefined) result.backref = operatorResult.backref
    if (operatorResult.threshold !== undefined) result.threshold = operatorResult.threshold
    if (operatorResult.unionTypes !== undefined) result.unionTypes = operatorResult.unionTypes
    if (operatorResult.prompt !== undefined) result.prompt = operatorResult.prompt
    if (operatorResult.isRequired) result.isRequired = true
    if (noun ? hasUniqueMark(type) : operatorResult.isUnique) result.isUnique = true
    if (operatorResult.isIndexed) result.isIndexed = true
    return result
  }

  // Parse after defaults and operators so quoted pipes and relation unions keep their meaning.
  if (noun && type.includes('|')) {
    const enumValues = type.split('|').map((part) => part.trim())
    if (enumValues.includes('') || new Set(enumValues).size !== enumValues.length) {
      throw new TypeError(`${noun.path}: expected distinct non-empty choices`)
    }
    // Choices are labels, so an unquoted 1, true or null is text here rather than a value.
    const choice = typeof defaultValue === 'string' ? defaultValue : defaultText
    if (hasDefault && !enumValues.includes(choice)) {
      throw new TypeError(`${noun.path}: default must match a declared choice`)
    }
    return {
      name,
      type: 'enum',
      enumValues,
      isArray: false,
      isOptional: false,
      isRelation: false,
      ...(hasDefault && { default: choice }),
    }
  }

  // Not an operator - parse as regular field
  let isArray = false
  let isOptional = false
  let isRequired = false
  let isUnique = false
  let isIndexed = false
  let isRelation = false
  let relatedType: string | undefined
  let backref: string | undefined

  // Parse modifiers from the end, handling any order
  // Modifiers are: ?, [], !, #
  // Only parse if type doesn't contain spaces (prompts may have these characters)
  // Exception: generic types like map<string, int>? may contain spaces inside <>
  const hasGenericBrackets = type.includes('<') && type.includes('>')
  if (!type.includes(' ') || hasGenericBrackets) {
    let parsing = true
    while (parsing) {
      if (noun && type.endsWith('##')) {
        isUnique = true
        isIndexed = true
        type = type.slice(0, -2)
      } else if (type.endsWith('#')) {
        isIndexed = true
        type = type.slice(0, -1)
      } else if (type.endsWith('!')) {
        isRequired = true
        if (!noun) isUnique = true
        type = type.slice(0, -1)
      } else if (type.endsWith('?')) {
        isOptional = true
        type = type.slice(0, -1)
      } else if (type.endsWith('[]')) {
        isArray = true
        type = type.slice(0, -2)
      } else {
        parsing = false
      }
    }
  }

  if (noun) type = nounType(type, noun.nouns)

  // Parse parametric types: decimal(10,2), varchar(255), char(10), fixed(256)
  let precision: number | undefined
  let scale: number | undefined
  let length: number | undefined
  const parametricMatch = type.match(/^(\w+)\((.+)\)$/)
  if (parametricMatch) {
    const [, baseType, params] = parametricMatch
    if (baseType && PARAMETRIC_TYPES.has(baseType)) {
      type = baseType
      const paramParts = params!.split(',').map((p) => p.trim())
      if (baseType === 'decimal') {
        if (paramParts.length >= 1 && paramParts[0]) precision = parseInt(paramParts[0], 10)
        if (paramParts.length >= 2 && paramParts[1]) scale = parseInt(paramParts[1], 10)
      } else {
        // varchar, char, fixed all take a length parameter
        if (paramParts.length >= 1 && paramParts[0]) length = parseInt(paramParts[0], 10)
      }
    }
  }

  // Parse generic types: map<string, int>, struct<Address>, enum<Status>, ref<Post>, list<string>
  let keyType: string | undefined
  let valueType: string | undefined
  let structName: string | undefined
  let enumName: string | undefined
  let refTarget: string | undefined
  let elementType: string | undefined
  const genericMatch = type.match(/^(\w+)<(.+)>$/)
  if (genericMatch) {
    const [, baseType, content] = genericMatch
    if (baseType && GENERIC_TYPES.has(baseType)) {
      type = baseType
      let params = splitGenericParams(content!)
      if (noun && (baseType === 'map' || baseType === 'list')) {
        params = params.map((param) => nounType(param, noun.nouns))
      }
      if (baseType === 'map' && params.length >= 2) {
        keyType = params[0]
        valueType = params[1]
      } else if (baseType === 'struct' && params.length >= 1) {
        structName = params[0]
      } else if (baseType === 'enum' && params.length >= 1) {
        enumName = params[0]
      } else if (baseType === 'ref' && params.length >= 1) {
        refTarget = params[0]
      } else if (baseType === 'list' && params.length >= 1) {
        elementType = params[0]
      }
    }
  }

  // Resolve type aliases (e.g., bool -> boolean)
  if (Object.hasOwn(TYPE_ALIASES, type)) {
    type = TYPE_ALIASES[type]!
  }

  // As in parseOperator, only the first dot separates the type from the backref.
  const dot = type.indexOf('.')
  if (dot !== -1 && !type.startsWith('http')) {
    isRelation = true
    backref = type.slice(dot + 1)
    type = type.slice(0, dot)
    relatedType = type
  } else if (
    type[0] === type[0]?.toUpperCase() &&
    !isPrimitiveType(type) &&
    !type.includes(' ') && // Type names don't have spaces
    !type.startsWith('http') // Not a URL
  ) {
    // PascalCase non-primitive = relation without explicit backref
    isRelation = true
    relatedType = type
  }

  const result: ParsedField = {
    name,
    type,
    isArray,
    isOptional,
    isRelation,
  }
  if (isRequired) result.isRequired = true
  if (isUnique) result.isUnique = true
  if (isIndexed) result.isIndexed = true
  if (relatedType !== undefined) result.relatedType = relatedType
  if (backref !== undefined) result.backref = backref
  if (precision !== undefined) result.precision = precision
  if (scale !== undefined) result.scale = scale
  if (length !== undefined) result.length = length
  if (keyType !== undefined) result.keyType = keyType
  if (valueType !== undefined) result.valueType = valueType
  if (structName !== undefined) result.structName = structName
  if (enumName !== undefined) result.enumName = enumName
  if (refTarget !== undefined) result.refTarget = refTarget
  if (elementType !== undefined) result.elementType = elementType
  if (hasDefault) result.default = defaultValue
  return result
}

/**
 * Parse an entity definition
 *
 * Handles both simple type URI strings and object definitions with fields.
 * Collects $ prefixed properties as directives for downstream consumers,
 * supporting passthrough of IceType-style configuration like $partitionBy,
 * $index, $fts, $vector, etc.
 *
 * @param name - Entity name
 * @param definition - Entity definition (string URI or object with fields)
 * @returns Parsed entity with fields and directives
 */
function parseEntity(name: string, definition: NounInput[string], nouns?: NounInput): ParsedEntity {
  // Simple type URI string
  if (typeof definition === 'string') {
    const entity: ParsedEntity = {
      name,
      fields: new Map(),
    }
    entity.$type = definition
    return entity
  }

  if (nouns && (!definition || typeof definition !== 'object' || Array.isArray(definition))) {
    throw new TypeError(`${name}: expected a Noun declaration`)
  }

  // Object definition with fields
  const fields = new Map<string, ParsedField>()
  let $type: string | undefined
  const directives: Record<string, unknown> = {}

  for (const [fieldName, fieldDef] of Object.entries(definition)) {
    // Handle $type metadata
    if (fieldName === '$type') {
      if (nouns && typeof fieldDef !== 'string') {
        throw new TypeError(`${name}.$type: expected a string`)
      }
      $type = fieldDef as string
      continue
    }

    // Collect other $ prefixed directives for passthrough
    if (fieldName.startsWith('$')) {
      directives[fieldName] = fieldDef
      continue
    }

    // Parse field definition
    if (nouns) {
      const context = { path: `${name}.${fieldName}`, nouns }
      fields.set(fieldName, parseNounField(fieldName, fieldDef, context))
    } else if (typeof fieldDef === 'string' || Array.isArray(fieldDef)) {
      fields.set(fieldName, parseField(fieldName, fieldDef as string | [string]))
    }
  }

  const entity: ParsedEntity = {
    name,
    fields,
  }
  if ($type !== undefined) entity.$type = $type
  if (Object.keys(directives).length > 0) entity.directives = directives
  return entity
}

// =============================================================================
// Graph Function
// =============================================================================

/** Throws for `->Person.deals|Company`. The text after an arrow can also be no list of types. */
function refuseInnerBackref(path: string, field: ParsedField): void {
  const before = (field.unionTypes ?? [field.relatedType]).join('|')
  const members = `${before}.${field.backref}`.split('|').map((member) => member.trim())
  if (!members.every((member) => /^[A-Z]\w*(?:\.\w+)?$/.test(member))) return
  const types = members.map((member) => member.split('.')[0]).join('|')
  const name = members.find((member) => member.includes('.'))!.split('.')[1]
  throw new TypeError(
    `${path}: write the back reference once, after the last type. Every type gets it. Use '${types}.${name}'.`
  )
}

/**
 * Opt into the noun@1 data profile for Noun fields. A single ! requires a
 * value. Use ## for an indexed, unique value. Inline choices are literal,
 * as in Digital Objects. In "A | B!" the second label is "B!". Use a
 * named enum such as "enum<Status>!" to apply a field modifier.
 * Primitive names may be capitalized. A declared Noun takes a capitalized name first.
 * References support { ref, required?, array? } and $ directives stay separate.
 * Validate the resulting graph against the supplied entity set with validateGraph.
 */
export function Graph(input: NounInput, options: NounOptions): ParsedGraph
/**
 * Create a parsed graph schema from entity definitions
 *
 * The Graph() function is the main DSL for defining entity graphs. It accepts
 * a record of entity definitions and returns a fully parsed graph with
 * resolved type URIs and field relationships.
 *
 * ## Entity Definition Formats
 *
 * ### Simple Type Mapping
 * ```ts
 * const schema = Graph({
 *   User: 'https://schema.org.ai/Person',
 *   Org: 'https://schema.org.ai/Organization',
 * })
 * ```
 *
 * ### With Properties and Relationships
 * ```ts
 * const schema = Graph({
 *   User: 'https://schema.org.ai/Person',
 *   Post: {
 *     $type: 'https://schema.org.ai/BlogPosting',
 *     title: 'string',
 *     content: 'markdown',
 *     author: '->User.posts',        // forward exact with backref
 *     categories: ['~>Category'],    // forward fuzzy array
 *   },
 *   Category: {
 *     $type: 'https://schema.org.ai/Category',
 *     name: 'string',
 *   },
 * })
 * ```
 *
 * ### With Passthrough Directives
 * ```ts
 * const schema = Graph({
 *   User: {
 *     $type: 'https://schema.org.ai/Person',
 *     $partitionBy: ['tenantId'],     // IceType partition key
 *     $index: [['email'], ['createdAt']], // Secondary indexes
 *     $fts: ['bio'],                  // Full-text search fields
 *     id: 'uuid!',
 *     email: 'string!#',
 *     tenantId: 'string',
 *   },
 * })
 *
 * // Access directives
 * schema.entities.get('User')?.directives
 * // => { $partitionBy: ['tenantId'], $index: [['email'], ['createdAt']], $fts: ['bio'] }
 * ```
 *
 * @param input - Entity definitions
 * @returns Parsed graph with entities and type URIs
 *
 * @example Basic usage
 * ```ts
 * const schema = Graph({
 *   User: 'https://schema.org.ai/Person',
 *   Post: {
 *     $type: 'https://schema.org.ai/BlogPosting',
 *     title: 'string',
 *     author: '->User',
 *   },
 * })
 *
 * // Access entities
 * schema.entities.get('Post')
 * // => { name: 'Post', $type: '...', fields: Map { 'title' => ..., 'author' => ... } }
 *
 * // Access type URIs
 * schema.typeUris.get('User')
 * // => 'https://schema.org.ai/Person'
 * ```
 */
export function Graph(input: GraphInput): ParsedGraph
export function Graph(input: NounInput, options: NounOptions | undefined = undefined): ParsedGraph {
  // Existing uses such as schemas.map(Graph) pass a numeric index as the second argument.
  if (typeof options === 'number') options = undefined
  if (options !== undefined && options?.profile !== 'noun@1') {
    throw new TypeError('Unsupported Graph profile')
  }
  const entities = new Map<string, ParsedEntity>()
  const typeUris = new Map<string, string>()

  // Handle empty input - return empty graph
  if (!input || Object.keys(input).length === 0) {
    return { entities, typeUris }
  }

  // First pass: parse all entities
  for (const [entityName, definition] of Object.entries(input)) {
    const entity = parseEntity(entityName, definition, options && input)
    entities.set(entityName, entity)

    // Collect type URIs
    if (entity.$type) {
      typeUris.set(entityName, entity.$type)
    }
  }

  for (const [entityName, entity] of entities) {
    for (const [fieldName, field] of entity.fields) {
      if (field.operator && field.backref?.includes('|')) {
        refuseInnerBackref(`${entityName}.${fieldName}`, field)
      }
    }
  }

  // Second pass: create bi-directional relationships from backrefs
  for (const [entityName, entity] of entities) {
    for (const [fieldName, field] of entity.fields) {
      if (field.isRelation && field.relatedType && field.backref) {
        for (const type of field.unionTypes ?? [field.relatedType]) {
          const relatedEntity = entities.get(type)
          if (relatedEntity && !relatedEntity.fields.has(field.backref)) {
            // Auto-create the inverse relation
            // If Post.author -> User.posts, then User.posts -> Post[]
            relatedEntity.fields.set(field.backref, {
              name: field.backref,
              type: entityName,
              isArray: true, // Backref is always an array
              isOptional: false,
              isRelation: true,
              relatedType: entityName,
              backref: fieldName, // Points back to the original field
            })
          }
        }
      }
    }
  }

  return { entities, typeUris }
}

// =============================================================================
// Graph Utilities
// =============================================================================

/**
 * Get all entity names from a parsed graph
 */
export function getEntityNames(graph: ParsedGraph): string[] {
  return Array.from(graph.entities.keys())
}

/**
 * Get all type URIs from a parsed graph
 */
export function getTypeUris(graph: ParsedGraph): Map<string, string> {
  return graph.typeUris
}

/**
 * Get an entity by name from a parsed graph
 */
export function getEntity(graph: ParsedGraph, name: string): ParsedEntity | undefined {
  return graph.entities.get(name)
}

/**
 * Check if an entity exists in the graph
 */
export function hasEntity(graph: ParsedGraph, name: string): boolean {
  return graph.entities.has(name)
}

/**
 * Get all relationship fields for an entity
 */
export function getRelationshipFields(graph: ParsedGraph, entityName: string): ParsedField[] {
  const entity = graph.entities.get(entityName)
  if (!entity) return []

  return Array.from(entity.fields.values()).filter((field) => field.isRelation)
}

/**
 * Get all entities that reference a given entity
 */
export function getReferencingEntities(
  graph: ParsedGraph,
  entityName: string
): Array<{ entity: string; field: string }> {
  const result: Array<{ entity: string; field: string }> = []

  for (const [name, entity] of graph.entities) {
    for (const [fieldName, field] of entity.fields) {
      if (field.isRelation && (field.unionTypes ?? [field.relatedType]).includes(entityName)) {
        result.push({ entity: name, field: fieldName })
      }
    }
  }

  return result
}
