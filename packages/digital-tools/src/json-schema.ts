/**
 * JSON Schemas of tools.
 *
 * @packageDocumentation
 */

import type { JSONSchema } from 'ai-functions'
import { z, type ZodTypeAny } from 'zod'
import { zodToJsonSchema } from 'zod-to-json-schema'
import type { AnyTool, Schema, ToolParameter } from './types.js'

// As in ai-functions, which would bring every model provider into a Worker that imports this
const isZodSchema = (value: object): value is ZodTypeAny => '_def' in value && 'parse' in value

/**
 * Convert a schema to JSON Schema format. A Zod schema gives what the caller must send,
 * before defaults and transforms.
 */
export function toJSONSchema(schema: Schema, toolId: string): JSONSchema {
  if (isZodSchema(schema)) {
    if ('_zod' in schema) {
      throw new Error(
        `The input of the tool "${toolId}" is a schema of Zod 4, which cannot be converted here. Pass z.toJSONSchema(schema, { io: 'input' }) instead.`
      )
    }
    // JSON Schema says only of a property that it is optional. On its own, an optional schema would
    // become a choice between it and `not: {}`, which some providers refuse.
    const { properties } = zodToJsonSchema(z.object({ value: schema }), {
      $refStrategy: 'none',
      pipeStrategy: 'input',
    }) as JSONSchema
    return properties?.['value'] ?? {}
  }
  return schema as JSONSchema
}

/** What a parameter declares. A schema of Zod 4 cannot be converted here, so only its text is left. */
function parameterSchema({ schema, description }: ToolParameter, toolId: string): JSONSchema {
  const declared =
    typeof schema !== 'object' || schema === null || '_zod' in schema
      ? {}
      : toJSONSchema(schema, toolId)
  return { ...declared, description }
}

/** The fields of an object, and those of them that it always needs */
interface Fields {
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

/** One schema for a field that several parts of the whole declare */
function joinField(schemas: JSONSchema[], by: 'allOf' | 'anyOf'): JSONSchema {
  const texts = new Set<string>()
  const distinct = schemas.filter((schema) => {
    const text = JSON.stringify(schema)
    return !texts.has(text) && texts.add(text)
  })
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

/**
 * The fields that a schema declares, also in what it refers to and in its parts. `isObject` is false
 * if it allows something else, and undefined if it does not say.
 */
function collectFields(
  schema: JSONSchema,
  root: JSONSchema,
  parents: readonly JSONSchema[] = []
): Fields & { isObject: boolean | undefined } {
  // A schema that refers to itself says nothing new
  if (parents.includes(schema)) return { properties: {}, required: [], isObject: undefined }

  const { properties, required } = schema
  const type: unknown = schema.type
  let isObject =
    type === undefined
      ? isSchema(properties) || undefined
      : type === 'object' || (Array.isArray(type) && type.length === 1 && type[0] === 'object')
  const parts: Fields[] = [
    {
      properties: isSchema(properties) ? (properties as Record<string, JSONSchema>) : {},
      required: Array.isArray(required) ? required : [],
    },
  ]
  const collect = (part: unknown) =>
    collectFields(isSchema(part) ? part : {}, root, [...parents, schema])

  const rules = schema as Record<string, unknown>
  const all = Array.isArray(rules['allOf']) ? rules['allOf'] : []
  for (const part of [resolvePointer(rules['$ref'], root), ...all].filter(isSchema)) {
    const fields = collect(part)
    if (fields.isObject !== undefined) isObject = fields.isObject && isObject !== false
    parts.push(fields)
  }
  for (const key of ['anyOf', 'oneOf']) {
    const given = rules[key]
    if (!Array.isArray(given) || given.length === 0) continue
    const choices = given.map(collect)
    if (isObject === undefined) {
      if (choices.some((choice) => choice.isObject === false)) isObject = false
      else if (choices.every((choice) => choice.isObject)) isObject = true
    }
    parts.push(
      join(
        choices.filter((choice) => choice.isObject !== false),
        'anyOf'
      )
    )
  }
  return { ...join(parts, 'allOf'), isObject }
}

/**
 * The fields of a schema that describes an object: its own properties, or else those of what it refers
 * to and of its parts. Of a choice between objects, the fields of all, and as required what each of
 * them requires.
 *
 * Undefined for any other schema, which must become a parameter of its own. So does an object with
 * names that nobody knows, such as a dictionary, because a parameter needs a name.
 */
export function objectFields(schema: JSONSchema): Fields | undefined {
  const { type, properties, required = [] } = schema
  if (properties && (type === undefined || type === 'object')) {
    return { properties: properties as Record<string, JSONSchema>, required }
  }
  const { isObject, ...found } = collectFields(schema, schema)
  if (!isObject) return undefined
  const isClosed = (schema as Record<string, unknown>)['additionalProperties'] === false
  if (isClosed) return { properties: {}, required: [] }
  return Object.keys(found.properties).length > 0 ? found : undefined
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
  /** The same object if nothing changes, so that shared parts stay shared */
  const move = (value: unknown): unknown => {
    if (Array.isArray(value)) return keep(value, value.map(move))
    if (!isSchema(value) || hasOwnAddress(value)) return value
    const moved = Object.entries(value as Record<string, unknown>).map(([key, held]) => {
      if (key === '$recursiveRef') {
        throw new Error(
          `The input of the tool "${toolId}" is no object and has $recursiveRef, which would point to the whole input. Use $ref instead.`
        )
      }
      if ((key === '$ref' || key === '$dynamicRef') && typeof held === 'string') {
        const first = held.split('/')[1]
        const moves = /^#(\/|$)/.test(held) && !(first && DEFINITIONS.includes(first))
        return [key, moves ? `#/properties/${WRAPPED}${held.slice(1)}` : held]
      }
      if (HOLDS_SCHEMAS.has(key)) return [key, move(held)]
      if (HOLDS_NAMED_SCHEMAS.has(key) && isSchema(held)) {
        const named = Object.entries(held).map(([name, each]) => [name, move(each)])
        return [key, keep(held, Object.fromEntries(named))]
      }
      return [key, held]
    })
    return keep(value, Object.fromEntries(moved))
  }
  const keep = <T extends object>(before: T, after: T): T =>
    Object.entries(after).every(
      ([key, value]) => (before as Record<string, unknown>)[key] === value
    )
      ? before
      : after
  return move(schema) as JSONSchema
}

/**
 * What a schema of an object says beside its properties and those of them that it requires. Of any
 * other schema, only the definitions that it refers to. Nothing for a Zod object: Zod drops unknown
 * properties, but its JSON Schema refuses them.
 */
export function inputRules(schema: Schema, toolId: string): JSONSchema | undefined {
  const whole = toJSONSchema(schema, toolId)
  const { type: _type, properties, required: _required, ...others } = whole
  if (isZodSchema(schema) && properties) return undefined
  const fields = objectFields(whole)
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

/**
 * The input of a tool as the JSON Schema of an object, with all that the tool declares, for MCP.
 * `toolInputSchema()` gives the one for a model.
 */
export function fullInputSchema(
  tool: Pick<AnyTool, 'id' | 'parameters' | 'inputRules'>
): JSONSchema {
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
