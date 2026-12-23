/**
 * JSON Schemas of tools.
 *
 * @packageDocumentation
 */

import { isZodSchema, type JSONSchema } from 'ai-functions'
import { zodToJsonSchema } from 'zod-to-json-schema'
import type { AnyTool, Schema, ToolParameter } from './types.js'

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
    const { $schema: _, ...jsonSchema } = zodToJsonSchema(schema, {
      $refStrategy: 'none',
      pipeStrategy: 'input',
    }) as JSONSchema
    return jsonSchema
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
 * The input of a tool as the JSON Schema of an object, with the type of each parameter that
 * declares one. Give it to a model together with the tool.
 */
export function toolInputSchema(tool: Pick<AnyTool, 'id' | 'parameters'>): JSONSchema {
  return {
    type: 'object',
    properties: Object.fromEntries(
      tool.parameters.map((parameter) => [parameter.name, parameterSchema(parameter, tool.id)])
    ),
    required: tool.parameters.filter((p) => p.required).map((p) => p.name),
  }
}
