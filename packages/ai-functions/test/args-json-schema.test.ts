/** The arguments of a function, as the JSON Schema of a tool. */
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { createMemoryProvider } from 'digital-objects'
import { z } from 'zod'
import { z as z4 } from 'zod/v4'
import { createDigitalObjectsRegistry } from '../src/digital-objects-registry.js'
import { convertArgsToJSONSchema, defineFunction } from '../src/function-registry.js'

// Another copy of Zod 4 than the one in `ai-functions`, as an app has it: the package `zod@4`, which
// `ai-providers` gets with the AI SDK
const providers = createRequire(new URL('../../ai-providers/package.json', import.meta.url))
const { z: otherZ4 } = createRequire(providers.resolve('ai'))('zod') as { z: typeof z4 }

it('has another copy of Zod 4 to test with', () => {
  expect(otherZ4.string()._zod.version).toMatchObject({ major: 4 })
  expect(otherZ4.string()._zod.version).not.toEqual(z4.string()._zod.version)
})

const define = (args: unknown) =>
  defineFunction({ type: 'code', name: 'f', args, handler: () => 1 } as never)
const parameters = (args: unknown) => define(args).asTool().parameters

const text = { type: 'string' }
const number = { type: 'number' }
const order = { type: 'object', properties: { id: text }, required: ['id'] }

describe('arguments that are a JSON Schema', () => {
  it.each<[string, object]>([
    ['a type', { ...order, description: 'An order', additionalProperties: number }],
    ['a choice', { anyOf: [order, { type: 'object', properties: { name: text } }] }],
    ['one of several', { oneOf: [order], description: 'An order' }],
    ['parts', { allOf: [order, { required: ['name'] }] }],
    ['a reference', { $ref: '#/$defs/order', $defs: { order } }],
    ['properties and what is required', { properties: { id: text }, required: ['id'] }],
    ['no properties', { properties: {}, required: [] }],
    ['properties only', { properties: { id: text, price: { anyOf: [text, number] } } }],
  ])('stay the same with %s, as an object', (_what, args) => {
    expect(parameters(args)).toEqual({ type: 'object', ...args })
  })

  it.each<[string, object]>([
    ['anyOf', { anyOf: [text, number], description: 'An ID' }],
    ['oneOf', { oneOf: [text, number] }],
    ['allOf', { allOf: [text, { minLength: 2 }] }],
    ['enum', { enum: ['a', 1, null] }],
    ['notes only beside it', { enum: ['a'], description: 'Only this' }],
    ['const', { const: 'a' }],
    ['const with a default', { const: 1, default: 1 }],
    ['null', { type: ['string', 'null'], default: null }],
    ['nullable', { type: 'string', nullable: true, default: 'a' }],
    ['$ref', { $ref: 'https://example.com/order.json' }],
  ])('can be one field, with %s', (_what, field) => {
    expect(parameters({ field, list: [field] }).properties).toEqual({
      field,
      list: { type: 'array', items: field },
    })
  })
})

describe('fields with the name of a keyword', () => {
  it.each<[string, object]>([
    ['type', { type: 'The type of the order', id: 'The ID' }],
    ['type with options', { type: 'order | refund', id: 'The ID' }],
    ['properties', { properties: { rooms: 'How many (number)' }, city: 'The city' }],
    ['enum', { enum: ['The members'], name: 'The name' }],
    ['const', { const: 'The value', name: 'The name' }],
    ['anyOf', { anyOf: ['The choices'] }],
    ['$ref', { $ref: 'The reference', id: 'The ID' }],
    ['properties and required', { properties: { rooms: 'How many' }, required: ['What'] }],
    ['def and type', { type: 'The type', def: { type: 'The type' } }],
  ])('stay fields: %s', (_what, args) => {
    for (const schema of [parameters(args), parameters({ args }).properties!['args']!]) {
      expect(schema.type).toBe('object')
      expect(Object.keys(schema.properties!)).toEqual(Object.keys(args))
      expect(schema.required).toEqual(Object.keys(args))
    }
  })
})

it('has the fields enum and const, because all arguments together are always an object', () => {
  for (const args of [{ const: 'The value', title: 'The title' }, { enum: ['The members'] }])
    expect(Object.keys(parameters(args).properties!)).toEqual(Object.keys(args))
})

it('is a JSON Schema with a def', () => {
  const args = { type: 'object', properties: { id: text }, def: { type: 'object' } }
  expect(parameters(args)).toEqual(args)
})

describe.each([
  ['3', z],
  ['4', z4 as unknown as typeof z],
  ['4 from another copy', otherZ4 as unknown as typeof z],
])('arguments of Zod %s', (_version, zod) => {
  const fields = {
    id: zod.union([zod.string(), zod.number()]).describe('An ID'),
    status: zod.enum(['open', 'paid']).optional(),
    kind: zod.literal('order'),
    note: zod.string().nullable(),
    limit: zod.number().default(10).describe('At most'),
    period: zod.object({ from: zod.string().describe('Start') }).describe('When'),
  }
  const expected = {
    id: { description: 'An ID' },
    status: { type: 'string', enum: ['open', 'paid'] },
    kind: { const: 'order' },
    limit: { type: 'number', default: 10, description: 'At most' },
    period: { description: 'When', properties: { from: { type: 'string', description: 'Start' } } },
  }

  it.each([
    ['an object', zod.object(fields).describe('A search')],
    ['its fields', fields],
  ])('keep all as %s', (_what, args) => {
    const schema = parameters(args)
    expect(schema).toMatchObject({ type: 'object', properties: expected })
    expect(schema.required).toEqual(['id', 'kind', 'note', 'period'])
    expect(JSON.stringify(schema.properties!['id'])).toMatch(/"string".*"number"/)
    expect(JSON.stringify(schema.properties!['note'])).toMatch(/"string".*"null"/)
    if (args !== fields) expect(schema.description).toBe('A search')
  })

  it('keep each description', () => {
    const item = zod.string().describe('Item')
    const args = zod.object({
      list: zod.array(item).describe('List').optional(),
      late: zod.string().optional().describe('Late'),
    })
    expect(parameters(args).properties).toEqual({
      list: { type: 'array', description: 'List', items: { type: 'string', description: 'Item' } },
      late: { type: 'string', description: 'Late' },
    })
  })

  it('keep a choice between objects', () => {
    const args = zod.union([zod.object({ a: zod.string() }), zod.object({ b: zod.number() })])
    expect(parameters(args)).toMatchObject({
      type: 'object',
      anyOf: [{ properties: { a: text } }, { properties: { b: number } }],
    })
  })

  it('keep the rule for other fields', () => {
    const args = zod.object({ a: zod.string() }).catchall(zod.number())
    expect(convertArgsToJSONSchema(args)).toMatchObject({ additionalProperties: number })
    const prices = zod.record(zod.string(), zod.number())
    expect(parameters({ prices }).properties!['prices']).toMatchObject({
      additionalProperties: number,
    })
  })

  it('say whether a value that is changed first can be left out', () => {
    const fields = {
      count: zod.preprocess(Number, zod.number()),
      code: zod.preprocess((value) => (value as string).trim(), zod.string()),
    }
    if (zod !== z) expect(parameters(zod.object(fields)).required).toEqual(['count', 'code'])
    if (zod !== z) expect(parameters(fields).required).toEqual(['count', 'code'])
  })

  it('take a date, which has no form in Zod 4', () => {
    expect(parameters({ on: zod.date() }).required).toEqual(['on'])
  })
})

it('leaves out examples that have no form in JSON', () => {
  const args = z4.object({ id: z4.number().meta({ examples: [1n, 2] }) })
  expect(parameters(args).properties).toEqual({ id: { type: 'number', examples: [2] } })
})

describe('a function from storage', () => {
  const load = async (args: unknown) => {
    const provider = createMemoryProvider()
    await (await createDigitalObjectsRegistry({ provider })).setAsync('f', define(args))
    const stored = await (await createDigitalObjectsRegistry({ provider })).getAsync('f')
    return stored!.asTool().parameters
  }

  it('has the same arguments as before', async () => {
    for (const args of [{ id: 'The ID', n: 'How many (number)' }, { anyOf: [order] }, {}])
      expect(await load(args)).toEqual(parameters(args))
  })

  it('allows any arguments if only the JSON of a Zod schema is left', async () => {
    const schemas = [z, z4, otherZ4].flatMap((zod) => {
      const each = zod as typeof z
      return [each.object({ a: each.string() }), each.string(), each.enum(['a', 'b'])]
    })
    for (const schema of schemas) {
      const args = JSON.parse(JSON.stringify(schema))
      expect(await load(args)).toEqual({ type: 'object' })
      expect((await load({ args })).properties).toEqual({ args: {} })
    }
  })
})
