/**
 * JSON Schemas of tools.
 *
 * @packageDocumentation
 */

import type { JSONSchema } from 'ai-functions'
import { zod3ToJSONSchema } from 'ai-functions/zod3-json-schema'
import type { ZodTypeAny } from 'zod'
import type { AnyTool, Schema, ToolParameter } from './types.js'

// As in ai-functions, which would bring every model provider into a Worker that imports this
const isZodSchema = (value: object): value is ZodTypeAny => '_def' in value && 'parse' in value

/**
 * Convert a schema to JSON Schema format. A Zod schema gives what the caller must send,
 * before defaults and transforms.
 */
export function toJSONSchema(
  schema: Schema,
  toolId: string,
  options: { removeAdditionalStrategy?: 'strict' } = {}
): JSONSchema {
  if (isZodSchema(schema)) {
    if ('_zod' in schema) {
      throw new Error(
        `The input of the tool "${toolId}" is a schema of Zod 4, which cannot be converted here. Pass z.toJSONSchema(schema, { io: 'input' }) instead.`
      )
    }
    return zod3ToJSONSchema(schema, options).schema
  }
  return schema as JSONSchema
}

/** Whether a value has a form in JSON. A BigInt has none. */
function hasJSON(value: unknown): boolean {
  try {
    return JSON.stringify(value) !== undefined
  } catch {
    return false
  }
}

/** What a parameter declares. A schema of Zod 4 cannot be converted here, so only its text is left. */
function parameterSchema(parameter: ToolParameter, toolId: string): JSONSchema {
  const { schema, description, default: value } = parameter
  const examples = parameter.examples?.filter(hasJSON) ?? []
  const declared =
    typeof schema !== 'object' || schema === null || '_zod' in schema
      ? {}
      : toJSONSchema(schema, toolId)
  return {
    ...(hasJSON(value) && { default: value }),
    ...(examples.length > 0 && { examples }),
    ...declared,
    description,
  }
}

/** The fields of an object, and those of them that it always needs */
export interface Fields {
  properties: Record<string, JSONSchema>
  required: string[]
}

const isSchema = (value: unknown): value is JSONSchema =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** What `#/$defs/order` points to, or undefined if that is not in the schema */
function resolvePointer(reference: unknown, root: JSONSchema): JSONSchema | undefined {
  if (typeof reference !== 'string' || !/^#(\/|$)/.test(reference)) return undefined
  let found: unknown = root
  for (const part of reference.split('/').slice(1)) {
    let key = part
    try {
      key = decodeURIComponent(part)
    } catch {
      // Not encoded
    }
    key = key.replace(/~1/g, '/').replace(/~0/g, '~')
    if (typeof found !== 'object' || found === null || !Object.hasOwn(found, key)) return undefined
    found = (found as Record<string, unknown>)[key]
  }
  return isSchema(found) ? found : undefined
}

/** Whether two schemas say the same. They can share parts, be very deep or contain themselves. */
function isSame(first: unknown, second: unknown): boolean {
  const compared = new Map<object, Set<object>>()
  const pairs: Array<[unknown, unknown]> = [[first, second]]
  for (let pair = pairs.pop(); pair; pair = pairs.pop()) {
    const [a, b] = pair
    if (Object.is(a, b)) continue
    if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
    const others = compared.get(a) ?? new Set()
    if (others.has(b)) continue
    compared.set(a, others.add(b))
    const keys = Object.keys(a)
    if (Array.isArray(a) !== Array.isArray(b) || keys.length !== Object.keys(b).length) return false
    for (const key of keys) {
      if (!Object.hasOwn(b, key)) return false
      pairs.push([(a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]])
    }
  }
  return true
}

/** One schema for a field that several parts of the whole declare */
function joinField(schemas: JSONSchema[], by: 'allOf' | 'anyOf'): JSONSchema {
  const distinct: JSONSchema[] = []
  /** The same, by what they say without looking deeper, so that few need to be compared */
  const alike = new Map<string, JSONSchema[]>()
  for (const schema of new Set(schemas)) {
    const values = Object.entries(schema).filter(([, value]) => typeof value !== 'object')
    const key = JSON.stringify(values.sort(([a], [b]) => (a < b ? -1 : 1)))
    const others = alike.get(key) ?? []
    // With some of them, since each comparison with thousands of others would take seconds in all
    if (others.slice(0, 20).some((other) => isSame(other, schema))) continue
    others.push(schema)
    alike.set(key, others)
    distinct.push(schema)
  }
  return distinct.length === 1 ? distinct[0]! : { [by]: distinct }
}

function join(parts: Fields[], by: 'allOf' | 'anyOf'): Fields {
  const names = [...new Set(parts.flatMap(({ properties }) => Object.keys(properties)))]
  const isNeeded = ({ required }: Fields, name: string) => required.includes(name)
  return {
    // Not by assignment, which would lose a field with the name `__proto__`
    properties: Object.fromEntries(
      names.map((name) => [
        name,
        joinField(
          parts.flatMap(({ properties }) =>
            Object.hasOwn(properties, name) ? [properties[name]!] : []
          ),
          by
        ),
      ])
    ),
    required: [...new Set(parts.flatMap(({ required }) => required))].filter((name) =>
      by === 'allOf'
        ? parts.some((part) => isNeeded(part, name))
        : parts.every((part) => isNeeded(part, name))
    ),
  }
}

/** What a schema says of the objects that it allows */
interface Collected extends Fields {
  /** False if it allows something else, and undefined if it does not say */
  isObject: boolean | undefined
  /** It says that there can be other names, or has no names at all */
  hasMore: boolean
  /** The same holds for one of its choices or parts, so that its fields are not all that can be sent */
  isOpen: boolean
}

const NOTHING: Collected = {
  properties: {},
  required: [],
  isObject: undefined,
  hasMore: false,
  isOpen: false,
}

/** How deep and how often `collectFields()` looks. A larger schema becomes a parameter of its own. */
const MAX_DEPTH = 200
const MAX_LOOKS = 10_000

const hasNames = ({ properties }: Fields) => Object.keys(properties).length > 0

/** What a schema itself says of names that are not in its properties */
function otherNames(schema: JSONSchema): 'some' | 'none' | undefined {
  const { additionalProperties, unevaluatedProperties, patternProperties } = schema as Record<
    string,
    unknown
  >
  const hasPatterns = isSchema(patternProperties) && Object.keys(patternProperties).length > 0
  if (hasPatterns || additionalProperties || unevaluatedProperties) return 'some'
  return additionalProperties === false ? 'none' : undefined
}

/**
 * What a schema refers to, if its draft ignores all that stands beside a `$ref`. Up to draft 7 it does.
 * A schema that does not name its draft is read as a later one.
 */
function onlyTarget(schema: JSONSchema, root: JSONSchema): JSONSchema | undefined {
  const { $schema } = root as Record<string, unknown>
  if (typeof $schema !== 'string' || !/\/draft-0[3-7]\//.test($schema)) return undefined
  return resolvePointer((schema as Record<string, unknown>)['$ref'], root)
}

/**
 * The fields that a schema declares, also in what it refers to and in its parts. Undefined if it is
 * too large to say.
 */
function collectFields(root: JSONSchema): Collected | undefined {
  const known = new Map<JSONSchema, Collected>()
  /** The schemas that are being read, with their depth */
  const open = new Map<JSONSchema, number>()
  let looks = 0
  let isTooLarge = false
  /** The least depth of a schema that was met again inside itself */
  let loop = Infinity

  function read(part: unknown): Collected {
    const schema: JSONSchema = isSchema(part) ? part : {}
    const found = known.get(schema)
    if (found) return found
    // A schema that refers to itself says nothing new
    const at = open.get(schema)
    if (at !== undefined) {
      loop = Math.min(loop, at)
      return NOTHING
    }
    isTooLarge ||= open.size >= MAX_DEPTH || ++looks > MAX_LOOKS
    if (isTooLarge) return NOTHING

    const depth = open.size
    const outerLoop = loop
    loop = Infinity
    open.set(schema, depth)
    const result = readParts(schema)
    open.delete(schema)
    // Inside a loop it can say less than on its own, so that is not kept
    if (loop < depth) loop = Math.min(loop, outerLoop)
    else {
      known.set(schema, result)
      loop = outerLoop
    }
    return result
  }

  function readParts(schema: JSONSchema): Collected {
    const only = onlyTarget(schema, root)
    if (only) return read(only)
    const { properties, required } = schema
    const type: unknown = schema.type
    let isObject =
      type === undefined
        ? isSchema(properties) || undefined
        : type === 'object' || (Array.isArray(type) && type.length === 1 && type[0] === 'object')
    let hasMore = otherNames(schema) === 'some'
    let isOpen = false
    const parts: Fields[] = [
      {
        properties: isSchema(properties) ? (properties as Record<string, JSONSchema>) : {},
        required: Array.isArray(required) ? required : [],
      },
    ]

    const rules = schema as Record<string, unknown>
    const target = resolvePointer(rules['$ref'], root)
    const all = Array.isArray(rules['allOf']) ? rules['allOf'].filter(isSchema) : []
    for (const part of target ? [target, ...all] : all) {
      const fields = read(part)
      if (fields.isObject !== undefined) isObject = fields.isObject && isObject !== false
      // A reference says the same as what it refers to, so that can have more names as this can
      if (part === target) hasMore ||= fields.hasMore
      else isOpen ||= fields.hasMore
      isOpen ||= fields.isOpen
      parts.push(fields)
    }
    const declares = parts.some(hasNames)
    for (const key of ['anyOf', 'oneOf']) {
      const given = rules[key]
      if (!Array.isArray(given) || given.length === 0) continue
      const choices = given.map(read)
      if (isObject === undefined) {
        if (choices.some((choice) => choice.isObject === false)) isObject = false
        else if (choices.every((choice) => choice.isObject)) isObject = true
      }
      const objects = choices.filter((choice) => choice.isObject !== false)
      isOpen ||= objects.some(
        (choice) =>
          choice.hasMore ||
          choice.isOpen ||
          // It says nothing, or only what it requires, of fields that nothing else declares
          (!declares && choice !== NOTHING && choice.isObject === undefined && !hasNames(choice))
      )
      parts.push(join(objects, 'anyOf'))
    }
    const fields = join(parts, 'allOf')
    if (isObject && !hasNames(fields) && otherNames(schema) !== 'none') hasMore = true
    return { ...fields, isObject, hasMore, isOpen }
  }

  const result = read(root)
  return isTooLarge ? undefined : result
}

/**
 * The fields of a schema that describes an object: its own properties, or else those of what it refers
 * to and of its parts. Of a choice between objects, the fields of all, and as required what each of
 * them requires.
 *
 * Undefined for any other schema, which must become a parameter of its own. So does an object with
 * names that nobody knows, such as a dictionary, also as a choice or part, because a parameter needs a
 * name. Only an object with `type: 'object'` and properties always gives those, and loses other names.
 */
export function objectFields(schema: JSONSchema): Fields | undefined {
  const { type, properties, required = [] } = schema
  const refersOnly = onlyTarget(schema, schema) !== undefined
  const hasParts = ['$ref', 'allOf', 'anyOf', 'oneOf'].some((key) => key in schema)
  const isPlain = type === undefined && otherNames(schema) !== 'some' && !hasParts
  if (properties && (type === 'object' || isPlain)) {
    return { properties: properties as Record<string, JSONSchema>, required }
  }
  const found = collectFields(schema)
  if (!found?.isObject) return undefined
  // It allows no field of its parts
  if (otherNames(schema) === 'none' && !refersOnly)
    return { properties: properties ?? {}, required }
  return hasNames(found) && !found.hasMore && !found.isOpen
    ? { properties: found.properties, required: found.required }
    : undefined
}

/** The name of the parameter for an input that is no object */
export const WRAPPED = 'input'

/** The keywords whose value is a schema, a list of schemas, or schemas by name */
const HOLDS_SCHEMAS = new Set(
  (
    'items additionalItems prefixItems contains additionalProperties unevaluatedProperties ' +
    'unevaluatedItems propertyNames contentSchema not if then else allOf anyOf oneOf'
  ).split(' ')
)
const HOLDS_NAMED_SCHEMAS = new Set(
  'properties patternProperties dependentSchemas dependencies $defs definitions'.split(' ')
)

/** Sets a field, also `__proto__`, which an assignment would lose */
const setOwn = (copy: object, key: string, value: unknown) =>
  Object.defineProperty(copy, key, { value, enumerable: true, configurable: true, writable: true })

/** Whether references such as `#` in the schema start at the schema itself, wherever it is */
const hasOwnAddress = (schema: JSONSchema) => {
  const { $id } = schema as Record<string, unknown>
  return typeof $id === 'string' && !$id.startsWith('#')
}

/**
 * The schema as the parameter `input`: `#` and `#/items` in it become `#/properties/input` and
 * `#/properties/input/items`. The definitions move to the top of the whole, so references to them stay.
 */
export function wrappedSchema(schema: JSONSchema, toolId: string): JSONSchema {
  // Not by recursion, because a schema can be very deep, share its parts or contain itself
  type Held = Record<string, unknown>
  /** The schemas, lists of them and schemas by name, each with what holds it */
  const holders = new Map<object, Held[]>()
  const found: Array<[value: object, isNamed: boolean]> = []
  const look = (value: unknown, holder?: Held, isNamed = false) => {
    if (typeof value !== 'object' || value === null) return
    let known = holders.get(value)
    if (!known) {
      holders.set(value, (known = []))
      found.push([value, isNamed])
    }
    if (holder) known.push(holder)
  }
  const references = new Map<object, Array<[key: string, reference: string]>>()
  look(schema)
  // Grows while it runs
  for (const [value, isNamed] of found) {
    const held = value as Held
    if (isNamed || Array.isArray(value)) {
      for (const each of Object.values(held)) look(each, held)
      continue
    }
    if (hasOwnAddress(value as JSONSchema)) continue
    for (const [key, each] of Object.entries(held)) {
      if (key === '$recursiveRef') {
        throw new Error(
          `The input of the tool "${toolId}" is no object and has $recursiveRef, which would point to the whole input. Use $ref instead.`
        )
      }
      if ((key === '$ref' || key === '$dynamicRef') && typeof each === 'string') {
        const first = each.split('/')[1]
        if (!/^#(\/|$)/.test(each) || (first && DEFINITIONS.includes(first))) continue
        const moved: [string, string] = [key, `#/properties/${WRAPPED}${each.slice(1)}`]
        references.set(value, [...(references.get(value) ?? []), moved])
      } else if (HOLDS_SCHEMAS.has(key)) look(each, held)
      else if (HOLDS_NAMED_SCHEMAS.has(key) && isSchema(each)) look(each, held, true)
    }
  }

  /** The copies of what changes. All else stays the same object, so that shared parts stay shared. */
  const copies = new Map<object, object>()
  const changed = [...references.keys()]
  for (const value of changed) {
    if (copies.has(value)) continue
    copies.set(value, Array.isArray(value) ? [...value] : Object.fromEntries(Object.entries(value)))
    changed.push(...(holders.get(value) ?? []))
  }
  const named = new Map(found)
  for (const [value, copy] of copies) {
    const isWhole = named.get(value) || Array.isArray(value)
    for (const [key, each] of Object.entries(value)) {
      const moved = typeof each === 'object' && each !== null && copies.get(each)
      if (moved && (isWhole || HOLDS_SCHEMAS.has(key) || HOLDS_NAMED_SCHEMAS.has(key))) {
        setOwn(copy, key, moved)
      }
    }
    for (const [key, reference] of references.get(value) ?? []) setOwn(copy, key, reference)
  }
  return (copies.get(schema) ?? schema) as JSONSchema
}

/**
 * What a schema of an object says beside its properties and those of them that it requires. Of any
 * other schema, only the definitions that it refers to. A Zod object refuses unknown properties only
 * if it is strict. Otherwise Zod drops them, but its JSON Schema refuses them.
 *
 * @param fields - What `objectFields()` gives for the schema, before it became the parameter `input`
 */
export function inputRules(
  schema: Schema,
  toolId: string,
  fields: Fields | undefined
): JSONSchema | undefined {
  const whole = toJSONSchema(schema, toolId)
  const { type: _type, properties, required: _required, ...others } = whole
  if (isZodSchema(schema) && properties) {
    const { additionalProperties } = toJSONSchema(schema, toolId, {
      removeAdditionalStrategy: 'strict',
    })
    if (additionalProperties === true) delete others['additionalProperties']
    else others['additionalProperties'] = additionalProperties
  }
  // Any other schema becomes the parameter `input`. Its references start at the top of the whole.
  // With an address of its own they start at the schema itself, so its definitions stay in it.
  if (!fields) return hasOwnAddress(whole) ? undefined : definitionsOf(whole)

  const unknown = [...new Set(whole.required)].filter(
    (name) => !Object.hasOwn(fields.properties, name)
  )
  const rules = { ...others, ...(unknown.length > 0 && { required: unknown }) }
  return Object.keys(rules).length > 0 ? rules : undefined
}

const DEFINITIONS = ['$defs', 'definitions']

function definitionsOf(schema: JSONSchema): JSONSchema | undefined {
  const found = Object.entries(schema).filter(([key]) => DEFINITIONS.includes(key))
  return found.length > 0 ? Object.fromEntries(found) : undefined
}

/** The schema without the definitions that the whole has at its top */
function withoutDefinitionsOf(whole: JSONSchema | undefined, schema: JSONSchema): JSONSchema {
  const definitions: Record<string, unknown> = (whole && definitionsOf(whole)) ?? {}
  return Object.fromEntries(
    Object.entries(schema).filter(([key, value]) => !value || definitions[key] !== value)
  )
}

/** Some model providers refuse a tool with one of these at the top of its input */
const REFUSED_AT_TOP = ['anyOf', 'oneOf', 'allOf', 'not', 'enum', 'const', 'if', 'then', 'else']

/** Whether a schema names a draft before 2020-12, where a tuple has its schemas in `items` */
const isOlder = ({ $schema }: Record<string, unknown>) =>
  typeof $schema === 'string' && !$schema.includes('2020-12')

/**
 * The schema with its tuples as in JSON Schema 2020-12: `items: [a, b]` with `additionalItems: c`,
 * which it refuses, becomes `prefixItems: [a, b]` with `items: c`.
 */
function withPrefixItems(schema: JSONSchema): JSONSchema {
  type Held = Record<string, unknown>
  // Not by recursion, because a schema can be very deep, share its parts or contain itself
  const copies = new Map<object, object>()
  const found: Array<[value: Held, isWhole: boolean, copy: object]> = []
  const copyOf = (value: unknown, isNamed = false): unknown => {
    if (typeof value !== 'object' || value === null || isOlder(value as Held)) return value
    if (!copies.has(value)) {
      const copy = Array.isArray(value) ? [] : {}
      copies.set(value, copy)
      found.push([value as Held, isNamed || Array.isArray(value), copy])
    }
    return copies.get(value)
  }
  const result = copyOf(schema) as JSONSchema
  // Grows while it runs
  for (const [value, isWhole, copy] of found) {
    const list = !isWhole && value['items']
    const isTuple = Array.isArray(list)
    // An empty list is not allowed in `prefixItems` and says nothing, and one that is there stays
    const isLeftOut = isTuple && (list.length === 0 || 'prefixItems' in value)
    for (const [key, each] of Object.entries(value)) {
      if (isLeftOut && key === 'items') continue
      const name = !isTuple ? key : { items: 'prefixItems', additionalItems: 'items' }[key] ?? key
      let part = each
      if (isWhole || HOLDS_SCHEMAS.has(key)) part = copyOf(each)
      else if (HOLDS_NAMED_SCHEMAS.has(key)) part = copyOf(each, true)
      else if (key === '$ref' && String(each).startsWith('#')) {
        part = String(each).replace(/\/items(?=\/\d)/g, '/prefixItems')
      }
      setOwn(copy, name, part)
    }
  }
  return result
}

/** The input of a tool for MCP, whose clients read a schema as JSON Schema 2020-12 */
export function mcpInputSchema(tool: Parameters<typeof fullInputSchema>[0]): JSONSchema {
  // MCP takes only objects as properties, so not `false`
  const parameters = tool.parameters.map((parameter) =>
    (parameter.schema as unknown) === false ? { ...parameter, schema: { not: {} } } : parameter
  )
  return withPrefixItems(fullInputSchema({ ...tool, parameters }))
}

/**
 * The input of a tool as the JSON Schema of an object, with all that the tool declares.
 * `mcpInputSchema()` gives the one for MCP, and `toolInputSchema()` the one for a model.
 */
function fullInputSchema(tool: Pick<AnyTool, 'id' | 'parameters' | 'inputRules'>): JSONSchema {
  return {
    ...tool.inputRules,
    type: 'object',
    properties: Object.fromEntries(
      tool.parameters.map((parameter) => [
        parameter.name,
        withoutDefinitionsOf(tool.inputRules, parameterSchema(parameter, tool.id)),
      ])
    ),
    required: [
      ...tool.parameters.filter((p) => p.required).map((p) => p.name),
      ...(tool.inputRules?.required ?? []),
    ],
  }
}

/**
 * The input of a tool as the JSON Schema of an object, with the type of each parameter that
 * declares one. Give it to a model together with the tool.
 *
 * Of a parameter with a schema of Zod 4, only the description is left, because it cannot be converted
 * here. Declare `z.toJSONSchema(schema, { io: 'input' })` to keep its type.
 *
 * A choice between whole inputs, such as an `anyOf` beside the properties, is left out, because some
 * providers refuse it. Say it in the description of the tool. So is what allows fields that are no
 * parameter, or can require them, such as `patternProperties` or a `$ref` beside the properties:
 * `toolInputForModel()` of `ai-functions` drops these fields. `toMCP()` keeps both, and `$schema`.
 */
export function toolInputSchema(
  tool: Pick<AnyTool, 'id' | 'parameters' | 'inputRules'>
): JSONSchema {
  const full = fullInputSchema(tool)
  const names = Object.keys(full.properties ?? {})
  /** Whether a rule such as `dependentRequired` is broken, or can require a field that is no parameter */
  const requiresOther = (rule: unknown) =>
    typeof rule !== 'object' ||
    rule === null ||
    Object.values(rule).some(
      (each) => !Array.isArray(each) || each.some((name) => !names.includes(name))
    )
  const refused = Object.entries(full)
    .filter(
      ([key, rule]) =>
        REFUSED_AT_TOP.includes(key) ||
        // These can require a field that is no parameter
        key === '$ref' ||
        key === 'dependentSchemas' ||
        // The second is the older form of both, so it can also have schemas
        (['dependentRequired', 'dependencies'].includes(key) && requiresOther(rule))
    )
    .map(([key]) => key)
  const input = Object.fromEntries(
    Object.entries(full).filter(([key, rule]) => {
      if (key === 'patternProperties' || key === '$schema') return false
      if (key === 'additionalProperties') return rule === false
      // It would forbid the fields that one of the rules left out declares
      if (key === 'unevaluatedProperties') return rule === false && refused.length === 0
      return !refused.includes(key)
    })
  )
  return { ...input, required: full.required?.filter((name) => names.includes(name)) ?? [] }
}
