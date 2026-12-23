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

/**
 * What a schema of an object says beside its properties. Nothing for a Zod schema: Zod drops unknown
 * properties, but its JSON Schema refuses them.
 */
export function inputRules(schema: Schema, toolId: string): JSONSchema | undefined {
  const {
    type,
    properties,
    required: _required,
    $schema: _version,
    ...rules
  } = toJSONSchema(schema, toolId)
  const hasRules = type === 'object' && properties && Object.keys(rules).length > 0
  return hasRules && !isZodSchema(schema) ? rules : undefined
}

/** Some model providers refuse a tool with one of these at the top of its input */
const REFUSED_AT_TOP = ['anyOf', 'oneOf', 'allOf', 'not', 'enum', 'if', 'then', 'else']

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
      tool.parameters.map((parameter) => [parameter.name, parameterSchema(parameter, tool.id)])
    ),
    required: tool.parameters.filter((p) => p.required).map((p) => p.name),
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
 * parameter, or can require them, such as `patternProperties` or a `$ref` beside the properties: `toolInputForModel()` of `ai-functions` drops these fields.
 * `toMCP()` keeps both.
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
  return Object.fromEntries(
    Object.entries(full).filter(([key, rule]) => {
      if (key === 'patternProperties') return false
      if (key === 'additionalProperties') return rule === false
      // It would forbid the fields that one of the rules left out declares
      if (key === 'unevaluatedProperties') return rule === false && refused.length === 0
      return !refused.includes(key)
    })
  )
}
