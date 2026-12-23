/** The input of a tool as JSON Schema, for a model or MCP. */
import { expect, it } from 'vitest'
import { z } from 'zod'
import { defineTool, toMCP, toolInputSchema, type AnyTool } from '../src/index.js'

const tool = (schema: unknown, required = true) =>
  ({
    id: 'a.b',
    name: 'A',
    description: 'A',
    parameters: [{ name: 'x', description: 'X', required, schema }],
  } as unknown as AnyTool)

it.each([
  ['a type', { type: 'number' }, { type: 'number' }],
  ['a choice of types', { anyOf: [{ type: 'number' }] }, { anyOf: [{ type: 'number' }] }],
  ['a list of values', { enum: ['a', 1] }, { enum: ['a', 1] }],
  ['a Zod schema', z.array(z.string()), { type: 'array', items: { type: 'string' } }],
  ['an optional Zod schema', z.string().optional(), { type: 'string' }],
  ['optional inside others', z.string().optional().default('a'), { type: 'string', default: 'a' }],
  ['a nullable Zod schema', z.string().nullish(), { type: ['string', 'null'] }],
  ['a Zod schema without a form in JSON', z.function(), {}],
  ['a schema of Zod 4', { _zod: {} }, {}],
  ['nothing', undefined, {}],
])('keeps %s', (_what, schema, expected) => {
  const input = {
    type: 'object',
    properties: { x: { ...expected, description: 'X' } },
    required: ['x'],
  }
  expect(toolInputSchema(tool(schema))).toEqual(input)
  expect(toMCP(tool(schema)).inputSchema).toEqual(input)
})

it('names only required parameters as required', () => {
  expect(toolInputSchema(tool({}, false)).required).toEqual([])
})

it('takes an optional Zod object for the input as the object', () => {
  const { parameters } = defineTool({
    id: 'a.b',
    name: 'A',
    description: 'A',
    category: 'data',
    input: z.object({ x: z.number() }).optional(),
    handler: async () => undefined,
  })
  expect(parameters).toMatchObject([{ name: 'x', required: true, schema: { type: 'number' } }])
})
