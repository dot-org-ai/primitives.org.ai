/**
 * Schemas of Zod 3 as JSON Schema. Apart from the rest, so that a Worker can use it without the
 * model providers.
 *
 * @packageDocumentation
 */

import { z, type ZodTypeAny, type ZodTypeDef } from 'zod'
import { ignoreOverride, parseDef, zodToJsonSchema, type Options } from 'zod-to-json-schema'
import { restoreProtoField } from './own-field.js'
import type { JSONSchema } from './types.js'

/** What this reads of a schema of Zod 3 */
interface Def extends ZodTypeDef {
  typeName?: string
  /** What it is made of. The name depends on the type. */
  innerType?: ZodTypeAny
  schema?: ZodTypeAny
  in?: ZodTypeAny
  type?: ZodTypeAny
  getter?: () => ZodTypeAny
  options?: ZodTypeAny[]
  left?: ZodTypeAny
  right?: ZodTypeAny
  value?: unknown
  shape?: () => Record<string, ZodTypeAny | undefined>
}

const ALWAYS_OPTIONAL = ['Optional', 'Default', 'Catch', 'Undefined', 'Void', 'Any', 'Unknown']

/**
 * Whether the caller can leave the value out. The `isOptional()` of Zod would try it with
 * `undefined`, and so call the functions in the schema. An async one can then end the process.
 */
function isOptional(schema: ZodTypeAny): boolean {
  const def = schema._def as Def
  const type = def.typeName?.replace(/^Zod/, '') ?? ''
  if (ALWAYS_OPTIONAL.includes(type)) return true
  if (type === 'Literal') return def.value === undefined
  if (type === 'Union') return def.options!.some(isOptional)
  if (type === 'Intersection') return isOptional(def.left!) && isOptional(def.right!)
  if (type === 'Lazy') return isOptional(def.getter!())
  // Others with a `type`, such as a list, are values of their own
  const inner = def.innerType ?? def.schema ?? def.in ?? (type === 'Branded' ? def.type : undefined)
  return inner !== undefined && isOptional(inner)
}

/**
 * The converter asks each field of an object with `isOptional()`. This gives it a copy of the object
 * whose fields answer without a call of a function in the schema.
 */
function withoutCalls(): NonNullable<Options['override']> {
  // One copy of each, because the converter finds a schema that contains itself by its `def`
  const copies = new Map<ZodTypeDef, ZodTypeDef>()
  return (def, refs) => {
    const { typeName, shape } = def as Def
    if (typeName !== 'ZodObject' || copies.get(def) === def) return ignoreOverride
    let copy = copies.get(def)
    if (!copy) {
      const fields = Object.entries(shape!()).map(([name, field]) => [
        name,
        field && { _def: field._def, isOptional: () => isOptional(field) },
      ])
      copy = { ...def, shape: () => Object.fromEntries(fields) } as ZodTypeDef
      copies.set(def, copy).set(copy, copy)
    }
    const converted = parseDef(copy, refs)
    if (converted && 'properties' in converted) restoreProtoField(converted.properties)
    return converted
  }
}

/**
 * A schema of Zod 3 as the JSON Schema of what the caller must send, before defaults and transforms,
 * and whether it can be left out. It calls no function that checks or changes a value.
 */
export function zod3ToJSONSchema(
  schema: ZodTypeAny,
  options: Pick<Partial<Options>, 'removeAdditionalStrategy'> = {}
): { schema: JSONSchema; isOptional: boolean } {
  // JSON Schema says only of a property that it is optional. On its own, an optional schema would
  // become a choice between it and `not: {}`, which some providers refuse.
  const { properties, required } = zodToJsonSchema(z.object({ value: schema }), {
    $refStrategy: 'none',
    pipeStrategy: 'input',
    override: withoutCalls(),
    ...options,
  }) as JSONSchema
  return { schema: properties?.['value'] ?? {}, isOptional: !required?.includes('value') }
}
