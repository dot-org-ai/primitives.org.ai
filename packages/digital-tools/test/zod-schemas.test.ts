/** A tool with a Zod schema describes its input to agents and catalogues. */
import { expect, it, vi } from 'vitest'
import { z } from 'zod'
import { z as z4 } from 'zod/v4'
import { defineTool, toMCP } from '../src/index.js'
import type { Schema } from '../src/types.js'

const tool = (input: Schema) =>
  defineTool({
    id: 'orders.find',
    name: 'Find orders',
    description: 'Find orders',
    category: 'data',
    input,
    handler: () => null,
  })

const orders = z.object({
  customer: z.string().email().describe('Email of the customer'),
  status: z.enum(['open', 'paid']).optional(),
  limit: z.number().int().max(100).default(10),
  tags: z.array(z.string()).optional(),
  period: z.object({ from: z.string(), to: z.string().optional() }).optional(),
})

it('gives each property of a Zod object its own parameter', () => {
  expect(tool(orders).parameters).toMatchObject([
    {
      name: 'customer',
      description: 'Email of the customer',
      required: true,
      schema: { type: 'string', format: 'email' },
    },
    { name: 'status', required: false, schema: { type: 'string', enum: ['open', 'paid'] } },
    { name: 'limit', required: false, default: 10, schema: { type: 'integer', maximum: 100 } },
    { name: 'tags', required: false, schema: { type: 'array', items: { type: 'string' } } },
    {
      name: 'period',
      required: false,
      schema: {
        type: 'object',
        properties: { from: { type: 'string' }, to: { type: 'string' } },
        required: ['from'],
      },
    },
  ])
})

it('gives MCP clients the input that the caller must send', () => {
  const { inputSchema } = toMCP(tool(orders))
  expect(Object.keys(inputSchema.properties!)).toHaveLength(5)
  expect(inputSchema.required).toEqual(['customer'])
})

it('describes the input of a schema that transforms or refines it', () => {
  const schema = orders.pick({ customer: true }).refine(() => true)
  expect(tool(schema).parameters).toMatchObject([{ name: 'customer', required: true }])
  const text = z.string().transform(Number).describe('An ID')
  expect(tool(text).parameters).toMatchObject([
    { name: 'input', description: 'An ID', schema: { type: 'string' } },
  ])
})

it('calls no function of the schema', () => {
  const trim = vi.fn(async (value: string | undefined) => value!.trim())
  const slug = z.string().optional().transform(trim)
  const { inputSchema } = toMCP(tool(z.object({ slug, nested: z.object({ slug }) })))
  expect(inputSchema.required).toEqual(['nested'])
  expect(inputSchema.properties!['nested']).not.toHaveProperty('required')
  expect(trim).not.toHaveBeenCalled()
})

it('repeats a schema that is used twice, instead of pointing to it', () => {
  const address = z.object({ city: z.string() })
  const [, billing] = tool(z.object({ shipping: address, billing: address })).parameters
  expect(billing?.schema).toMatchObject({ properties: { city: { type: 'string' } } })
})

it('refuses a schema of Zod 4, which it cannot convert', () => {
  const schema = z4.object({ id: z4.string() }) as unknown as Schema
  expect(() => tool(schema)).toThrow(/orders\.find.*Zod 4.*z\.toJSONSchema/)
  expect(tool(z4.toJSONSchema(z4.object({ id: z4.string() })) as Schema).parameters).toHaveLength(1)
})
