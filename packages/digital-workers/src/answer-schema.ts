import { schema as toZod, type SimpleSchema } from 'ai-functions'
import { jsonOf } from './options.js'

type Fields = Record<string, unknown>

const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isType: Record<string, (value: unknown) => boolean> = {
  object: isObject,
  array: Array.isArray,
  string: (value) => typeof value === 'string',
  number: (value) => typeof value === 'number',
  integer: Number.isInteger,
  boolean: (value) => typeof value === 'boolean',
  null: (value) => value === null,
}
const isTypeName = (value: unknown) => typeof value === 'string' && Object.hasOwn(isType, value)

/**
 * Checks `type`, `properties`, `required`, `items` and `enum`. Any other keyword, and a part
 * that is no schema, refuses nothing.
 */
function fitsJsonSchema(value: unknown, schema: unknown): boolean {
  if (!isObject(schema)) return true
  const { type, properties, required, items } = schema
  if (value === null && schema['nullable'] === true) return true
  const types = Array.isArray(type) ? type : [type]
  if (types.every(isTypeName) && !types.some((name: string) => isType[name]!(value))) return false
  if (Array.isArray(schema['enum'])) {
    const json = jsonOf(value)
    if (!schema['enum'].some((member) => jsonOf(member) === json)) return false
  }
  if (Array.isArray(value)) return value.every((item) => fitsJsonSchema(item, items))
  if (!isObject(value)) return true
  return (
    (!Array.isArray(required) || required.every((key) => Object.hasOwn(value, key as string))) &&
    Object.entries(isObject(properties) ? properties : {}).every(
      ([key, part]) => !Object.hasOwn(value, key) || fitsJsonSchema(value[key], part)
    )
  )
}

function fitsShortForm(value: unknown, schema: Fields): boolean {
  let zod
  try {
    zod = toZod(schema as SimpleSchema)
  } catch {
    return true // It is no short form, so it cannot refuse an answer
  }
  return zod.safeParse(value).success
}

/**
 * The form of a schema. Every key of the short form is a field, so `{ type: 'string', name:
 * 'The name' }` asks for two fields. It is `either` when a field can also be a keyword.
 */
function formOf(schema: Fields): 'json' | 'short' | 'either' {
  const { type, properties, items, required, additionalProperties } = schema
  const isTyped = isTypeName(type) || (Array.isArray(type) && type.every(isTypeName))
  const isList = (key: string) => Array.isArray(schema[key]) && schema[key].every(isObject)
  if (
    (isTyped && (Object.keys(schema).length === 1 || isObject(properties) || isObject(items))) ||
    typeof schema['$schema'] === 'string' ||
    typeof schema['$ref'] === 'string' ||
    ['anyOf', 'oneOf', 'allOf'].some(isList) ||
    typeof additionalProperties === 'boolean' ||
    isObject(additionalProperties) ||
    (isObject(properties) && Array.isArray(required))
  ) {
    return 'json'
  }
  const isAnnotated =
    isTyped && Object.keys(schema).every((key) => key === 'type' || ANNOTATIONS.has(key))
  const hasKeyword =
    isAnnotated ||
    Array.isArray(required) ||
    Array.isArray(schema['enum']) ||
    (isTyped && Array.isArray(items)) ||
    [properties, items].some(isObject) ||
    // The short form has only texts, lists and objects
    Object.values(schema).some((part) => typeof part !== 'string' && typeof part !== 'object')
  return hasKeyword ? 'either' : 'short'
}

/** Keywords of a JSON Schema whose value is a text, as in the short form */
const ANNOTATIONS = new Set([
  'title',
  'description',
  'format',
  'pattern',
  'default',
  'const',
  '$id',
])

/**
 * Whether the answer of a model fits a simple schema of ai-functions, or a JSON Schema. When
 * the form of the schema is not clear, the answer may fit either.
 */
export function fits(value: unknown, schema: Fields): boolean {
  const form = formOf(schema)
  return (
    (form !== 'short' && fitsJsonSchema(value, schema)) ||
    (form !== 'json' && fitsShortForm(value, schema))
  )
}
