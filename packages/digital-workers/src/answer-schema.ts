// Not from `ai-functions` itself, which would bring every model provider into the Worker
import { schema as toZod, type SimpleSchema } from 'ai-functions/schema'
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
 * Checks `type`, `properties`, `required`, `items`, `enum` and `const`. Any other keyword, and a part
 * that is no schema, refuses nothing.
 */
function fitsJsonSchema(value: unknown, schema: unknown): boolean {
  if (!isObject(schema)) return true
  const { type, properties, required, items } = schema
  if (value === null && schema['nullable'] === true) return true
  const types = Array.isArray(type) ? type : [type]
  if (types.every(isTypeName) && !types.some((name: string) => isType[name]!(value))) return false
  const { enum: members, const: only } = schema
  for (const allowed of [members, only !== undefined && [only]]) {
    if (!Array.isArray(allowed)) continue
    const json = jsonOf(value)
    if (!allowed.some((member) => jsonOf(member) === json)) return false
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

const isText = (value: unknown) => typeof value === 'string'
const isSchema = (value: unknown) => isObject(value) || typeof value === 'boolean'

/**
 * The keywords of a JSON Schema whose value can also be a part of the short form, which has
 * only texts, lists and objects. Each has a check of its value.
 */
const KEYWORDS = new Map<string, (value: unknown) => boolean>([
  ['type', (value) => (Array.isArray(value) ? value.every(isTypeName) : isTypeName(value))],
  ...['title', 'description', 'format', 'pattern'].map((key) => [key, isText] as const),
  ...['$id', '$anchor', '$dynamicAnchor', '$dynamicRef', '$recursiveRef', '$comment'].map(
    (key) => [key, isText] as const
  ),
  ...['$defs', '$vocabulary'].map((key) => [key, isObject] as const),
  ...['contentEncoding', 'contentMediaType'].map((key) => [key, isText] as const),
  ...['const', 'default', 'example'].map((key) => [key, () => true] as const),
  ...['enum', 'required', 'examples', 'prefixItems'].map((key) => [key, Array.isArray] as const),
  ...['not', 'if', 'then', 'else', 'contains', 'contentSchema'].map(
    (key) => [key, isSchema] as const
  ),
  ...['propertyNames', 'unevaluatedItems', 'unevaluatedProperties', 'additionalItems'].map(
    (key) => [key, isSchema] as const
  ),
  ...['properties', 'patternProperties', 'definitions', 'dependencies'].map(
    (key) => [key, isObject] as const
  ),
  ...['dependentRequired', 'dependentSchemas', 'discriminator', 'externalDocs', 'xml'].map(
    (key) => [key, isObject] as const
  ),
  ['items', (value) => isObject(value) || (Array.isArray(value) && value.every(isObject))],
])

const isKeyword = ([key, value]: [string, unknown]) =>
  key.startsWith('x-') || KEYWORDS.get(key)?.(value) === true

/** Keywords that are unlikely names of a field, unlike `$id`, `title`, `description` or `items` */
const SIGNS = new Set([
  ...['type', 'not', 'if', 'then', 'else', 'contentSchema', 'patternProperties', 'propertyNames'],
  ...['dependentRequired', 'dependentSchemas', 'unevaluatedItems', 'unevaluatedProperties'],
])
const isSign = (key: string) => (key.startsWith('$') && key !== '$id') || SIGNS.has(key)

/**
 * The form of a schema. Every key of the short form is a field, so `{ type: 'string', name:
 * 'The name' }` asks for two fields. It is `either` when the keys can also be keywords, and one
 * of them is a sign of JSON Schema. `{ title: 'The title', description: 'The text' }` has none.
 */
function formOf(schema: Fields): 'json' | 'short' | 'either' {
  const { type, properties, items, required, additionalProperties } = schema
  const isTyped = KEYWORDS.get('type')!(type)
  const isList = (key: string) => Array.isArray(schema[key]) && schema[key].every(isObject)
  const keys = Object.keys(schema)
  if (
    (keys.length === 1 && keys[0] === 'const') ||
    (isTyped && (keys.length === 1 || isObject(properties) || isObject(items))) ||
    isText(schema['$schema']) ||
    isText(schema['$ref']) ||
    ['anyOf', 'oneOf', 'allOf'].some(isList) ||
    isSchema(additionalProperties) ||
    (isObject(properties) && Array.isArray(required))
  ) {
    return 'json'
  }
  const mayBeJson =
    (Object.entries(schema).every(isKeyword) && keys.some(isSign)) ||
    Array.isArray(required) ||
    Array.isArray(schema['enum']) ||
    (isTyped && Array.isArray(items)) ||
    [properties, items].some(isObject) ||
    Object.values(schema).some((part) => !isText(part) && typeof part !== 'object')
  return mayBeJson ? 'either' : 'short'
}

/** Whether a value has lists or objects in more than `limit` levels */
export function isDeeperThan(limit: number, value: unknown): boolean {
  let level = [value]
  for (let depth = 0; level.length > 0; depth++) {
    if (depth > limit) return true
    level = level.flatMap((part) =>
      typeof part === 'object' && part !== null ? Object.values(part) : []
    )
  }
  return false
}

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
