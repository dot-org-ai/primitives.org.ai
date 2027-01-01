import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configureAIGeneration, createMemoryProvider, setProvider } from '../src/index.js'
import { createEntityOperations } from '../src/schema/entity-operations.js'
import { parseSchema } from '../src/schema/parse.js'
import type { DatabaseSchema } from '../src/index.js'
import { dynamicDB } from './utils/dynamic-db.js'

const { generateObject } = vi.hoisted(() => ({ generateObject: vi.fn() }))
vi.mock('ai-functions', () => ({ generateObject }))

function open<const S extends DatabaseSchema>(schema: S) {
  const provider = createMemoryProvider()
  const stored = async () => {
    const counts = Object.keys(schema).map(async (type) => (await provider.list(type)).length)
    return (await Promise.all(counts)).reduce((sum, count) => sum + count, 0)
  }
  const { db } = dynamicDB(schema, { provider })
  return { db, provider, stored, create: vi.spyOn(provider, 'create') }
}

describe.each([false, true])('required references with generation on: %s', (enabled) => {
  beforeEach(() => {
    configureAIGeneration({ enabled })
    generateObject.mockReset()
    generateObject.mockImplementation(async ({ schema }: { schema: object }) => ({
      object: Object.fromEntries(Object.keys(schema).map((key) => [key, `made ${key}`])),
    }))
  })
  afterEach(() => configureAIGeneration({ enabled: false }))

  it('refuses a cycle by name, before it generates or stores anything', async () => {
    const { db, create } = open({
      A: { name: 'string', x: '->X', b: '->B' },
      B: { name: 'string', a: '->A' },
      X: { name: 'string' },
    })
    await expect(db.A.create({ name: 'a' })).rejects.toMatchObject({
      name: 'ValidationError',
      message: expect.stringContaining('A.b -> B.a -> A'),
    })
    expect(create).not.toHaveBeenCalled()
    expect(generateObject).not.toHaveBeenCalled()
  })

  it('refuses a type that requires itself, and a cycle further on', async () => {
    const { db, create } = open({
      Node: { name: 'string', next: '->Node' },
      Start: { name: 'string', b: '->B' },
      B: { name: 'string', c: '->C' },
      C: { name: 'string', b: '->B' },
    })
    await expect(db.Node.create({ name: 'n' })).rejects.toThrow('Node.next -> Node')
    await expect(db.Start.create({ name: 's' })).rejects.toThrow('B.c -> C.b -> B')
    expect(create).not.toHaveBeenCalled()
  })

  it('refuses a cycle that a list or a search leads to, and keeps nothing', async () => {
    const { db, stored } = open({
      List: { name: 'string', items: ['->A'] },
      Match: { name: 'string', item: '~>A' },
      A: { name: 'string', b: '->B' },
      B: { name: 'string', a: '->A' },
    })
    const cycle = 'A.b -> B.a -> A'
    await expect(db.List.create({ name: 'l' }, { cascade: true })).rejects.toThrow(cycle)
    await expect(db.Match.create({ name: 'm' })).rejects.toThrow(cycle)
    expect(await stored()).toBe(0)
  })

  it('goes on when an existing record, or an optional or list reference, ends the cycle', async () => {
    const { db } = open({
      A: { name: 'string', b: '->B' },
      B: { name: 'string', a: '->A' },
      C: { name: 'string', d: '->D' },
      D: { name: 'string', c: '->C?' },
      E: { name: 'string', f: '->F' },
      F: { name: 'string', e: ['->E'] },
      G: { name: 'string', h: '->H' },
      H: { name: 'string', g: '<-G' },
    })
    const a = await db.A.create('a', { name: 'a', b: 'b' })
    await db.B.create('b', { name: 'b', a: a.$id })
    expect(await a['b']).toMatchObject({ $id: 'b' })
    for (const [type, field] of [
      ['C', 'd'],
      ['E', 'f'],
      ['G', 'h'],
    ] as const) {
      const made = await db[type].create({ name: 'x' })
      expect(await made[field]).toMatchObject({ $type: field.toUpperCase() })
    }
  })

  it('completes a long chain of required references', async () => {
    const chain = Object.fromEntries(
      Array.from({ length: 13 }, (_, i) => [
        `T${i}`,
        { name: 'string', ...(i < 12 && { next: `->T${i + 1}` }) },
      ])
    )
    const { db, provider } = open(chain as DatabaseSchema)
    await db['T0']!.create({ name: 'first' } as never)
    const [last] = await provider.list('T12')
    expect(last).toMatchObject({ name: expect.any(String) })
    expect((await provider.list('T11'))[0]!['next']).toBe(last!['$id'])
  })

  it('refuses a cycle in standalone entity operations', async () => {
    const schema = parseSchema({ A: { b: 'Which? ->B' }, B: { a: '->A' } })
    const provider = createMemoryProvider()
    setProvider(provider)
    const operations = createEntityOperations('A', schema.entities.get('A')!, schema)
    await expect(operations.create({} as never)).rejects.toThrow('B.a -> A.b -> B')
    expect(await provider.list('B')).toEqual([])
  })
})
