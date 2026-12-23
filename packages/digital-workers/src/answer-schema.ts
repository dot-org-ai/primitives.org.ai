import { schema as toZod, type SimpleSchema } from 'ai-functions'

type JsonSchema = {
  type?: string
  properties?: Record<string, JsonSchema>
  required?: string[]
  items?: JsonSchema
  enum?: unknown[]
}

const isType: Record<string, (value: unknown) => boolean> = {
  object: (value) => typeof value === 'object' && value !== null && !Array.isArray(value),
  array: Array.isArray,
  string: (value) => typeof value === 'string',
  number: (value) => typeof value === 'number',
  integer: Number.isInteger,
  boolean: (value) => typeof value === 'boolean',
  null: (value) => value === null,
}

/** Checks `type`, `properties`, `required`, `items` and `enum`, and ignores other keywords */
function fitsJsonSchema(value: unknown, schema: JsonSchema): boolean {
  if (typeof schema.type === 'string' && isType[schema.type]?.(value) === false) return false
  if (schema.enum && !schema.enum.includes(value)) return false
  if (Array.isArray(value)) {
    const { items } = schema
    return !items || value.every((item) => fitsJsonSchema(item, items))
  }
  if (typeof value !== 'object' || value === null) return true
  const has = (key: string) => Object.hasOwn(value, key)
  return (
    (schema.required ?? []).every(has) &&
    Object.entries(schema.properties ?? {}).every(
      ([key, part]) => !has(key) || fitsJsonSchema((value as Record<string, unknown>)[key], part)
    )
  )
}

/** Whether the answer of a model fits a simple schema of ai-functions, or a JSON Schema */
export function fits(value: unknown, schema: Record<string, unknown>): boolean {
  const { type, properties, items } = schema
  const isJsonSchema =
    typeof type === 'string' && type in isType && [properties, items].some(isType['object']!)
  if (isJsonSchema) return fitsJsonSchema(value, schema as JsonSchema)
  return toZod(schema as SimpleSchema).safeParse(value).success
}
