/** The input of a tool as JSON Schema, for a model or MCP. */
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { toolInputForModel } from 'ai-functions'
import { defineTool, toMCP, toolInputSchema, type AnyTool, type MCPTool } from '../src/index.js'
import { ToolServiceCore } from '../src/worker.js'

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

describe('what a schema says beside its properties', () => {
  const contact = {
    type: 'object',
    description: 'A contact',
    properties: { email: { $ref: '#/$defs/text' }, phone: { type: 'string' } },
    anyOf: [{ required: ['email'] }, { required: ['phone'] }],
    dependentRequired: { phone: ['email'] },
    additionalProperties: false,
    $defs: { text: { type: 'string' } },
  }
  const define = (input: unknown) =>
    defineTool({
      id: 'a.b',
      name: 'A',
      description: 'A',
      category: 'data',
      input: input as never,
      handler: async () => undefined,
    })

  it('is there for MCP', () => {
    const { inputSchema } = toMCP(define(contact))
    expect(inputSchema).toMatchObject(contact)
    expect(inputSchema.required).toEqual([])
    const service = new ToolServiceCore()
    expect(service.toMCP(define(contact)).inputSchema).toEqual(inputSchema)
  })

  it('stays when a tool of MCP is imported and exported again', () => {
    const service = new ToolServiceCore()
    const mcpTool = toMCP(define(contact))
    const again = (tool: MCPTool) => service.toMCP(service.fromMCP(tool, async () => undefined))
    expect(again(mcpTool)).toEqual(mcpTool)
    const { properties: _, ...inputSchema } = mcpTool.inputSchema
    expect(again({ ...mcpTool, inputSchema }).inputSchema).toEqual({
      ...inputSchema,
      properties: {},
    })
  })

  it('has no choice at the top for a model, because some providers refuse it', () => {
    const input = toolInputSchema(define(contact))
    expect(input).toMatchObject({ $defs: contact.$defs, additionalProperties: false })
    for (const choice of ['anyOf', 'oneOf', 'allOf', 'not'])
      expect(input).not.toHaveProperty(choice)
    const choices = { oneOf: [{}], allOf: [{}], not: {}, enum: [{}] }
    expect(toolInputSchema(define({ ...contact, ...choices }))).toEqual(input)
  })

  it('adds nothing for a Zod object', () => {
    const { inputSchema } = toMCP(define(z.object({ x: z.number() })))
    expect(Object.keys(inputSchema)).toEqual(['type', 'properties', 'required'])
  })

  it('has no rule for a model that could require a field that is no parameter', () => {
    const rules = {
      $ref: '#/$defs/withFax',
      dependentSchemas: { phone: { required: ['fax'] } },
      dependentRequired: { phone: ['fax'] },
      unevaluatedProperties: false,
    }
    const input = toolInputSchema(define({ ...contact, ...rules }))
    for (const field of Object.keys(rules)) {
      expect(input).not.toHaveProperty(field)
      expect(toMCP(define({ ...contact, ...rules })).inputSchema).toHaveProperty(field)
    }
    expect(toolInputSchema(define(contact))).toHaveProperty('dependentRequired')
  })

  it.each<[string, object]>([
    ['is no object', { dependentRequired: null }],
    ['has no list', { dependentRequired: { phone: null } }],
    ['has a text in place of a list', { dependentRequired: { phone: 'email' } }],
    ['names no parameter in its older form', { dependencies: { phone: ['fax'] } }],
    ['has a schema in its older form', { dependencies: { phone: { required: ['fax'] } } }],
  ])('has no rule for a model that %s', (_, rule) => {
    const { dependentRequired: _known, ...rest } = contact
    expect(toolInputSchema(define({ ...rest, ...rule }))).toEqual(toolInputSchema(define(rest)))
    const older = { ...rest, dependencies: { phone: ['email'] } }
    expect(toolInputSchema(define(older))).toHaveProperty('dependencies')
  })

  it('tells a model only of fields that arrive', async () => {
    const open = {
      ...contact,
      additionalProperties: { type: 'string' },
      patternProperties: { '^x-': { type: 'string' } },
      allOf: [{ properties: { fax: { type: 'string' } } }],
      unevaluatedProperties: false,
    }
    const input = toolInputSchema(define(open))
    for (const field of ['additionalProperties', 'patternProperties', 'unevaluatedProperties']) {
      expect(input).not.toHaveProperty(field)
      expect(toMCP(define(open)).inputSchema).toHaveProperty(field)
    }
    expect(toolInputSchema(define({ ...contact, additionalProperties: true }))).not.toHaveProperty(
      'additionalProperties'
    )
    // As services-as-software gives it to a model
    const forModel = toolInputForModel(input)
    expect(forModel.jsonSchema).toMatchObject({ additionalProperties: false })
    expect(await forModel.validate!({ email: 'a', phone: 'b' })).toEqual({
      success: true,
      value: { email: 'a', phone: 'b' },
    })
  })
})
