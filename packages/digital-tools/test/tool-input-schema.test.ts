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

it('keeps the default and the examples of a parameter', () => {
  const [parameter] = tool({ type: 'number' }).parameters
  const withValues = (schema: object) =>
    ({
      ...tool({}),
      parameters: [{ ...parameter, schema, default: 0, examples: [1, 2] }],
    } as AnyTool)
  const x = { type: 'number', description: 'X', default: 0, examples: [1, 2] }
  expect(toMCP(withValues({ type: 'number' })).inputSchema.properties).toEqual({ x })
  expect(toolInputSchema(withValues({ type: 'number' })).properties).toEqual({ x })
  // A BigInt has no form in JSON
  const [big] = withValues({ type: 'number' }).parameters
  const parameters = [{ ...big!, default: 1n, examples: [1n, 2] }]
  const { properties } = toMCP({ ...tool({}), parameters } as AnyTool).inputSchema
  expect(properties).toEqual({ x: { type: 'number', description: 'X', examples: [2] } })
  // What the schema itself says comes first
  expect(toMCP(withValues({ default: 5 })).inputSchema.properties!['x']!.default).toBe(5)
})

describe('for MCP only', () => {
  const both = (schema: object) => [toMCP(tool(schema)), toolInputSchema(tool(schema))] as const
  const x = (schema: object) => {
    const [mcp, model] = both(schema)
    const { description: _, ...forMCP } = mcp.inputSchema.properties!['x']!
    const { description: __, ...forModel } = model.properties!['x']!
    return { forMCP, forModel }
  }
  const [a, b] = [{ type: 'string' }, { type: 'number' }]

  it('a property that nothing fits is one still, as an object, which MCP needs', () => {
    expect(x(false as never)).toEqual({ forMCP: { not: {} }, forModel: {} })
    const service = new ToolServiceCore()
    expect(service.toMCP(tool(false)).inputSchema).toEqual(toMCP(tool(false)).inputSchema)
  })

  it('a tuple of Zod is one of JSON Schema 2020-12', () => {
    const size = { type: 'array', minItems: 2, maxItems: 2 }
    expect(x(z.tuple([z.string(), z.number()]))).toEqual({
      forMCP: { ...size, prefixItems: [a, b] },
      forModel: { ...size, items: [a, b] },
    })
    expect(x(z.tuple([z.string()]).rest(z.number())).forMCP).toEqual({
      type: 'array',
      minItems: 1,
      prefixItems: [a],
      items: b,
    })
    expect(x(z.tuple([])).forMCP).toEqual({ type: 'array', minItems: 0, maxItems: 0 })
    expect(x(z.array(z.object({ t: z.tuple([z.string()]) }))).forMCP).toMatchObject({
      items: { properties: { t: { prefixItems: [a] } } },
    })
  })

  it('changes only lists of schemas, and references to them', () => {
    const values = { default: { items: [a] }, enum: [{ items: [a] }], const: { items: [a] } }
    const same = { ...values, properties: { items: a }, items: b }
    expect(x(same).forMCP).toEqual(same)
    const draft7 = { $schema: 'http://json-schema.org/draft-07/schema#', items: [a] }
    expect(x(draft7).forMCP).toEqual(draft7)
    expect(x({ items: [a, { $ref: '#/properties/x/items/0' }] }).forMCP).toEqual({
      prefixItems: [a, { $ref: '#/properties/x/prefixItems/0' }],
    })
  })

  it('keeps a reference to another address, and prefixItems of its own', () => {
    const other = { anyOf: [{ $ref: 'https://schemas.example/items/1' }, { items: [a] }] }
    expect(x(other).forMCP).toEqual({ anyOf: [other.anyOf[0], { prefixItems: [a] }] })
    for (const both of [
      { prefixItems: [b], items: [a], additionalItems: a },
      { items: [a], additionalItems: a, prefixItems: [b] },
    ])
      expect(x(both).forMCP).toEqual({ prefixItems: [b], items: a })
  })

  it('takes a schema that contains itself, is very deep or shares its parts', () => {
    const loop: Record<string, unknown> = { items: [a] }
    loop['not'] = loop
    const copy = x(loop).forMCP as Record<string, any>
    expect(copy['not'].prefixItems).toEqual([a])
    expect(copy['not'].not).toBe(copy['not'])
    let deep: object = a
    for (let i = 0; i < 20_000; i++) deep = { items: [deep, deep] }
    expect(x(deep).forMCP).toHaveProperty('prefixItems')
  })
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
    const choices = { oneOf: [{}], allOf: [{}], not: {}, enum: [{}], const: {} }
    expect(toolInputSchema(define({ ...contact, ...choices }))).toEqual(input)
  })

  it('keeps required names that are no property, and its version, for MCP only', () => {
    const $schema = 'http://json-schema.org/draft-07/schema#'
    const input = { ...contact, $schema, required: ['fax', 'email'] }
    const { inputSchema } = toMCP(define(input))
    expect(inputSchema).toMatchObject({ $schema, required: ['email', 'fax'] })
    const service = new ToolServiceCore()
    const mcpTool = { name: 'a.b', description: 'A', inputSchema }
    const again = service.toMCP(service.fromMCP(mcpTool, async () => undefined))
    expect(again.inputSchema).toEqual(inputSchema)
    // A model could not give a field that it does not see
    expect(toolInputSchema(define(input))).toMatchObject({ required: ['email'] })
    expect(toolInputSchema(define(input))).not.toHaveProperty('$schema')
  })

  it('names a required field once', () => {
    const input = { ...contact, required: ['fax', 'email', 'fax', 'email'] }
    expect(toMCP(define(input)).inputSchema.required).toEqual(['email', 'fax'])
    expect(toolInputSchema(define(input))).toMatchObject({ required: ['email'] })
  })

  it.each(['$defs', 'definitions'])('keeps %s where the references point', (key) => {
    const defs = { orders: { type: 'array', items: { type: 'string' } } }
    const input = { $ref: `#/${key}/orders`, [key]: defs }
    const expected = {
      type: 'object',
      properties: { input: { $ref: input.$ref, description: 'Input value' } },
      required: ['input'],
      [key]: defs,
    }
    expect(toMCP(define(input)).inputSchema).toEqual(expected)
    expect(toolInputSchema(define(input))).toEqual(expected)
    // The parameter on its own is still complete
    expect(define(input).parameters[0]!.schema).toEqual(input)
  })

  it('leaves the definitions of a schema with its own $id in it, where its references start', () => {
    const Order = { type: 'object', properties: { id: { type: 'string' } } }
    const input = {
      $id: 'https://example.com/u',
      anyOf: [{ $ref: '#/$defs/Order' }, { type: 'string' }],
      $defs: { Order },
    }
    const expected = {
      type: 'object',
      properties: { input: { ...input, description: 'Input value' } },
      required: ['input'],
    }
    expect(toMCP(define(input)).inputSchema).toEqual(expected)
    expect(toolInputSchema(define(input))).toEqual(expected)
  })

  it('adds nothing for a Zod object', () => {
    const { inputSchema } = toMCP(define(z.object({ x: z.number() })))
    expect(Object.keys(inputSchema)).toEqual(['type', 'properties', 'required'])
  })

  it('keeps the description and default of a Zod object, and its rule for other fields', () => {
    const object = z.object({ x: z.number() })
    const rules = (input: unknown) => {
      const { type: _, properties, required, ...others } = toMCP(define(input)).inputSchema
      expect([Object.keys(properties!), required]).toEqual([['x'], ['x']])
      return others
    }
    expect(rules(object.describe('A point'))).toEqual({ description: 'A point' })
    expect(rules(object.default({ x: 1 }))).toEqual({ default: { x: 1 } })
    expect(rules(object.strict())).toEqual({ additionalProperties: false })
    expect(rules(object.strict().refine(() => true))).toEqual({ additionalProperties: false })
    expect(rules(object.catchall(z.string()))).toEqual({ additionalProperties: { type: 'string' } })
    // The same as without a rule
    expect(rules(object.passthrough())).toEqual({})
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

describe('an input without properties of its own', () => {
  const id = { type: 'string' }
  const order = { type: 'object', properties: { id, note: { type: 'string' } }, required: ['id'] }
  const define = (input: unknown) =>
    defineTool({
      id: 'a.b',
      name: 'A',
      description: 'A',
      category: 'data',
      input: input as never,
      handler: async (given: unknown) => given,
    })
  /** The parameters by name, with `!` for a required one */
  const names = (input: unknown) =>
    define(input).parameters.map(({ name, required }) => name + (required ? '!' : ''))

  it.each<[string, object, string[]]>([
    ['no type', { properties: { id }, required: ['id'] }, ['id!']],
    ['a type in a list', { ...order, type: ['object'] }, ['id!', 'note']],
    [
      'no type and a choice between other fields',
      { properties: { id }, anyOf: [{ properties: { x: id } }, { properties: { y: id } }] },
      ['id', 'x', 'y'],
    ],
    [
      'no type and a part that only requires',
      { properties: { id }, allOf: [{ required: ['id'] }] },
      ['id!'],
    ],
    ['no type and no field', { properties: {} }, []],
    ['a reference', { $ref: '#/$defs/order', $defs: { order } }, ['id!', 'note']],
    [
      'an encoded reference',
      { $ref: '#/$defs/a~1b%20c', $defs: { 'a/b c': order } },
      ['id!', 'note'],
    ],
    [
      'a reference to a reference',
      { $ref: '#/$defs/a', $defs: { a: { $ref: '#/$defs/b' }, b: order } },
      ['id!', 'note'],
    ],
    [
      'parts',
      { allOf: [order, { properties: { by: id }, required: ['by', 'note'] }] },
      ['id!', 'note!', 'by!'],
    ],
    [
      'a choice',
      { anyOf: [order, { type: 'object', properties: { id, sku: id }, required: ['id', 'sku'] }] },
      ['id!', 'note', 'sku'],
    ],
    [
      'a choice with a type',
      { type: 'object', oneOf: [{ properties: { a: id } }, { type: 'string' }] },
      ['a'],
    ],
    [
      'a type in a list and no other names',
      { ...order, type: ['object'], additionalProperties: false },
      ['id!', 'note'],
    ],
    ['no field at all', { type: 'object', additionalProperties: false }, []],
    [
      'a choice with an object without fields',
      { anyOf: [order, { type: 'object', additionalProperties: false }] },
      ['id', 'note'],
    ],
    [
      'more names, as they were lost before too',
      { ...order, additionalProperties: id },
      ['id!', 'note'],
    ],
    [
      'a reference in draft 7, which ignores what stands beside it',
      {
        $schema: 'http://json-schema.org/draft-07/schema#',
        $ref: '#/definitions/order',
        additionalProperties: false,
        definitions: { order },
      },
      ['id!', 'note'],
    ],
    [
      'a choice that only requires',
      { allOf: [{ ...order, anyOf: [{ required: ['id'] }, { required: ['note'] }] }] },
      ['id!', 'note'],
    ],
  ])('is an object with %s', (_, input, expected) => {
    expect(names(input)).toEqual(expected)
    const { inputSchema } = toMCP(define(input))
    expect(inputSchema).toMatchObject({ ...input, type: 'object' })
    expect(inputSchema.properties).not.toHaveProperty('input')
    // Imported and exported again, it says the same
    const service = new ToolServiceCore()
    const mcpTool = { name: 'a.b', description: 'A', inputSchema }
    expect(service.toMCP(service.fromMCP(mcpTool, async () => 0)).inputSchema).toEqual(inputSchema)
  })

  it.each<[string, object]>([
    ['a list', { type: 'array', items: id }],
    ['a choice with a text', { anyOf: [order, { type: 'string' }] }],
    ['a choice that says nothing of one part', { anyOf: [order, {}] }],
    ['a contradiction', { allOf: [order, { type: 'string' }] }],
    ['a dictionary, whose names are unknown', { type: 'object', additionalProperties: id }],
    ['an object or null', { ...order, type: ['object', 'null'] }],
    ['a reference to nothing', { $ref: '#/$defs/none', $defs: {} }],
    ['a reference to another file', { $ref: 'https://example.com/order.json' }],
    ['a reference to itself', { $ref: '#' }],
    ['anything', {}],
    [
      'names that follow a pattern',
      { type: 'object', patternProperties: { '^.*$': id }, additionalProperties: false },
    ],
    [
      'a choice with a dictionary',
      { anyOf: [order, { type: 'object', additionalProperties: id }] },
    ],
    [
      'no type and a part that is a dictionary',
      { properties: { id }, allOf: [{ additionalProperties: { type: 'number' } }] },
    ],
    [
      'no type and a choice with any object',
      { properties: { id }, anyOf: [order, { type: 'object' }] },
    ],
    [
      'no type and a reference to more names',
      { properties: { id }, $ref: '#/$defs/any', $defs: { any: { additionalProperties: id } } },
    ],
    ['more names and no type', { properties: { id }, additionalProperties: { type: 'number' } }],
    ['more names and a type in a list', { ...order, type: ['object'], additionalProperties: id }],
    [
      'a reference to an object with more names',
      { $ref: '#/$defs/order', $defs: { order: { ...order, patternProperties: { '^x-': id } } } },
    ],
    [
      'a reference to a dictionary in draft 7',
      {
        $schema: 'http://json-schema.org/draft-07/schema#',
        $ref: '#/definitions/any',
        additionalProperties: false,
        definitions: { any: { type: 'object', additionalProperties: id } },
      },
    ],
    ['a choice with any object', { anyOf: [order, { type: 'object' }] }],
    ['a choice of objects with a part that says nothing', { type: 'object', anyOf: [order, {}] }],
    [
      'a choice with a reference to a dictionary',
      { oneOf: [order, { $ref: '#/$defs/any' }], $defs: { any: { type: 'object' } } },
    ],
    [
      'a choice with an object with more names',
      { anyOf: [order, { ...order, additionalProperties: true }] },
    ],
    [
      'a part that is a dictionary',
      { allOf: [order, { type: 'object', additionalProperties: id }] },
    ],
    ['a part that is any object', { allOf: [order, { type: 'object' }] }],
    ['a choice in a part', { allOf: [{ anyOf: [order, { type: 'object' }] }] }],
  ])('is the parameter `input` for %s', (_, input) => expect(names(input)).toEqual(['input!']))

  it('keeps the parameters of a tool of MCP that has more names and no type', () => {
    const inputSchema = { properties: { id }, additionalProperties: id }
    const tool = new ToolServiceCore().fromMCP(
      { name: 'a.b', description: 'A', inputSchema: inputSchema as never },
      async () => 0
    )
    expect(tool.parameters.map(({ name }) => name)).toEqual(['id'])
    expect(toMCP(tool).inputSchema).toMatchObject(inputSchema)
  })

  it('gives the handler a dictionary that is one of the choices', async () => {
    const tool = define(z.union([z.object({ a: z.string() }), z.record(z.number())]))
    expect(names(z.union([z.object({ a: z.string() }), z.record(z.number())]))).toEqual(['input!'])
    const service = new ToolServiceCore()
    service.register(tool as AnyTool)
    expect(await service.executeTool('a.b', { input: { b: 1 } })).toEqual({ input: { b: 1 } })
  })

  it('reads a schema whose parts refer to each other many times', () => {
    const levels = 40
    const $defs = Object.fromEntries(
      Array.from({ length: levels }, (_, i) => {
        const $ref = `#/$defs/d${i + 1}`
        return [`d${i}`, { $ref, anyOf: [{ $ref }, { $ref }], allOf: [{ $ref }] }]
      })
    )
    const start = { $ref: '#/$defs/d0' }
    expect(names({ ...start, $defs: { ...$defs, [`d${levels}`]: order } })).toEqual(['id!', 'note'])
    // Each level also refers to the whole
    for (const def of Object.values($defs)) def.allOf.push({ $ref: '#' })
    expect(names({ ...start, $defs: { ...$defs, [`d${levels}`]: order } })).toHaveLength(1)
  })

  it('takes a schema that contains itself, is very deep or shares its parts', () => {
    const list: Record<string, unknown> = { type: 'array' }
    list.items = list
    expect(define(list).parameters[0]!.schema).toBe(list)
    const moved: Record<string, any> = { type: 'array', prefixItems: [{ $ref: '#' }] }
    moved.items = moved
    const schema = define(moved).parameters[0]!.schema as any
    expect(schema.prefixItems).toEqual([{ $ref: '#/properties/input' }])
    expect(schema.items).toBe(schema)

    let deep: object = { $ref: '#' }
    for (let i = 0; i < 20_000; i++) deep = { type: 'array', items: deep }
    let found: any = define(deep).parameters[0]!.schema
    while (found.items) found = found.items
    expect(found).toEqual({ $ref: '#/properties/input' })
    let parts: object = order
    for (let i = 0; i < 20_000; i++) parts = { allOf: [parts] }
    expect(names(parts)).toEqual(['input!'])

    let shared: object = { $ref: '#' }
    for (let i = 0; i < 40; i++) shared = { type: 'array', items: [shared, shared] }
    const [first, second] = (define(shared).parameters[0]!.schema as any).items
    expect(first).toBe(second)
    // The same for a field that two choices declare
    let field: object = id
    for (let i = 0; i < 40; i++) field = { type: 'array', items: [field, field] }
    const choice = (field: object) => ({ type: 'object', properties: { field } })
    expect(
      names({ anyOf: [choice(field), choice({ ...field }), choice(list), choice({ ...list })] })
    ).toEqual(['field'])
  })

  it('joins what the parts say of one field', () => {
    const schemaOf = (input: unknown) => define(input).parameters[0]!.schema
    const [a, b] = [{ const: 'a' }, { const: 'b' }]
    const parts = [a, b, a].map((kind) => ({ properties: { kind } }))
    expect(schemaOf({ anyOf: parts })).toEqual({ anyOf: [a, b] })
    expect(schemaOf({ allOf: parts })).toEqual({ allOf: [a, b] })
  })

  it('gives a model the fields, and the handler the object', async () => {
    const tool = define({ $ref: '#/$defs/order', $defs: { order } })
    expect(toolInputSchema(tool)).toMatchObject({
      type: 'object',
      properties: order.properties,
      required: ['id'],
    })
    const service = new ToolServiceCore()
    service.register(tool as AnyTool)
    expect(await service.executeTool('a.b', { id: '1' })).toEqual({ id: '1' })
  })

  it('is an object for a choice of Zod objects', () => {
    const input = z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('a'), x: z.number() }),
      z.object({ kind: z.literal('b') }),
    ])
    expect(names(input)).toEqual(['kind!', 'x'])
    expect(toMCP(define(input)).inputSchema).toHaveProperty('anyOf')
  })

  it('keeps a field with the name __proto__', () => {
    const properties = JSON.parse('{"__proto__":{"type":"string"}}')
    expect(names({ allOf: [{ properties }] })).toEqual(['__proto__'])
  })

  /** What a reference in the exported input points to */
  const follow = (whole: any, reference: string) =>
    reference
      .split('/')
      .slice(1)
      .reduce((at, key) => at?.[key], whole)

  it('points references to the parameter that the schema becomes', () => {
    const tree = {
      type: 'array',
      items: { anyOf: [{ $ref: '#' }, { $ref: '#/items/anyOf/2' }, { type: 'string' }] },
    }
    for (const { properties, ...rest } of [
      toMCP(define(tree)).inputSchema,
      toolInputSchema(define(tree)),
    ]) {
      const whole = { ...rest, properties } as any
      const [all, text] = whole.properties.input.items.anyOf
      expect(follow(whole, all.$ref)).toBe(whole.properties.input)
      expect(follow(whole, text.$ref)).toEqual({ type: 'string' })
    }
  })

  it('points references in a dictionary and in definitions to it, too', () => {
    const input = {
      type: 'object',
      additionalProperties: { $ref: '#/$defs/node' },
      $defs: { node: { anyOf: [{ $ref: '#' }, { $ref: '#/$defs/leaf' }] }, leaf: id },
    }
    const { inputSchema } = toMCP(define(input))
    expect(inputSchema).toEqual({
      type: 'object',
      properties: {
        input: {
          type: 'object',
          additionalProperties: { $ref: '#/$defs/node' },
          description: 'Input value',
        },
      },
      required: ['input'],
      $defs: {
        node: { anyOf: [{ $ref: '#/properties/input' }, { $ref: '#/$defs/leaf' }] },
        leaf: id,
      },
    })
  })

  it('changes no value and no field that only looks like a reference', () => {
    const data = { $ref: '#' }
    const input = {
      type: 'array',
      default: [data],
      items: { enum: [data], const: data, properties: { $ref: { type: 'string' } } },
    }
    expect(define(input).parameters[0]!.schema).toBe(input)
  })

  it('leaves a schema whole whose references start at its own address', () => {
    const input = {
      $id: 'https://example.com/list',
      type: 'array',
      items: { $ref: '#/$defs/id' },
      $defs: { id },
    }
    const { inputSchema } = toMCP(define(input))
    expect(inputSchema.properties).toEqual({ input: { ...input, description: 'Input value' } })
    expect(inputSchema).not.toHaveProperty('$defs')
  })

  it('refuses $recursiveRef there, which cannot point to a part', () => {
    const input = { type: 'array', items: { $recursiveRef: '#' } }
    expect(() => define(input)).toThrow('Use $ref instead')
  })
})
