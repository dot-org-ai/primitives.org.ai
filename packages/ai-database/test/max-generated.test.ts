import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DB,
  configureAIGeneration,
  createEntityOperations,
  createMemoryProvider,
  parseSchema,
  setProvider,
} from '../src/index.js'
import type { DatabaseSchema, DBOptions } from '../src/index.js'
import { dynamicDB } from './utils/dynamic-db.js'

const { generateObject } = vi.hoisted(() => ({ generateObject: vi.fn() }))
vi.mock('ai-functions', () => ({ generateObject }))

function open(schema: DatabaseSchema, options: DBOptions = {}) {
  const provider = createMemoryProvider()
  const stored = async () => {
    const lists = await Promise.all(Object.keys(schema).map((type) => provider.list(type)))
    return lists.flat().length
  }
  const { db } = dynamicDB(schema, { provider, ...options })
  return { db, provider, stored, create: vi.spyOn(provider, 'create') }
}

/** Every type requires two of the next one, so ten levels are 2,046 records below the first */
const doubling = (levels: number): DatabaseSchema =>
  Object.fromEntries(
    Array.from({ length: levels + 1 }, (_, n) => [
      `T${n}`,
      { name: 'string', ...(n < levels && { a: `->T${n + 1}`, b: `->T${n + 1}` }) },
    ])
  )

describe.each([false, true])('maxGenerated with generation on: %s', (enabled) => {
  beforeEach(() => {
    configureAIGeneration({ enabled })
    generateObject.mockReset()
    generateObject.mockImplementation(async ({ schema }: { schema: object }) => ({
      object: Object.fromEntries(Object.keys(schema).map((key) => [key, `made ${key}`])),
    }))
  })
  afterEach(() => configureAIGeneration({ enabled: false }))

  it('refuses required references that need more, before the first call and write', async () => {
    const { db, create } = open(doubling(10), { maxGenerated: 2045 })
    await expect(db['T0']!.create({ name: 'x' })).rejects.toMatchObject({
      name: 'ValidationError',
      message: expect.stringMatching(/2046 generated .*maxGenerated is 2045/),
    })
    expect(create).not.toHaveBeenCalled()
    expect(generateObject).not.toHaveBeenCalled()
  })

  it('allows exactly as many, and does not count the record itself', async () => {
    const { db, stored } = open(doubling(3), { maxGenerated: 14 })
    await db['T0']!.create({ name: 'x' })
    expect(await stored()).toBe(15)
  })

  it('does not count what the caller gives', async () => {
    const { db, stored } = open(doubling(2), { maxGenerated: 3 })
    await db['T2']!.create('t2', { name: 'x' })
    await db['T1']!.create('t1', { name: 'x', a: 't2', b: 't2' })
    await db['T0']!.create({ name: 'x', a: 't1' })
    expect(await stored()).toBe(6)
  })

  it('has no limit unless it is set', async () => {
    const { db, stored } = open(doubling(6))
    await db['T0']!.create({ name: 'x' })
    expect(await stored()).toBe(127)
  })

  it('is set for one call instead of that of DB()', async () => {
    const { db, stored } = open(doubling(2), { maxGenerated: 5 })
    await expect(db['T0']!.create({ name: 'x' })).rejects.toThrow('maxGenerated')
    await expect(db['T0']!.create('x', { name: 'x' }, { maxGenerated: 0 })).rejects.toThrow(
      'maxGenerated'
    )
    expect(await stored()).toBe(0)
    await db['T0']!.create({ name: 'x' }, { maxGenerated: 6 })
    expect(await stored()).toBe(7)
  })

  it('counts each create() by itself', async () => {
    const { db, stored } = open(doubling(1), { maxGenerated: 2 })
    const creates = [1, 2, 3].map((n) => () => db['T0']!.create({ name: `${n}` }))
    // vitest gives the real module to some imports of a mocked one that run at once
    if (enabled) for (const create of creates) await create()
    else await Promise.all(creates.map((create) => create()))
    expect(await stored()).toBe(9)
  })

  it('stops a search that would generate more, and undoes the rest', async () => {
    const schema = { Root: { name: 'string', a: '~>Leaf', b: '~>Pair' }, Leaf: { name: 'string' } }
    const all = { ...schema, Pair: { name: 'string', x: '->Leaf', y: '->Leaf' } }
    const { db, stored } = open(all, { maxGenerated: 3 })
    await expect(db['Root']!.create({ name: 'r', aHint: 'q', bHint: 'z' })).rejects.toThrow(
      /generated record\(s\) after the \d so far, but maxGenerated is 3/
    )
    expect(await stored()).toBe(0)
    // No call for the record that is over the limit, or for what it requires
    expect(generateObject.mock.calls.length).toBeLessThanOrEqual(1)
    await db['Root']!.create({ name: 'r', aHint: 'q', bHint: 'z' }, { maxGenerated: 4 })
    expect(await stored()).toBe(5)
  })

  it('says so when the number is too large to count', async () => {
    const { db, create } = open(doubling(1100), { maxGenerated: 5 })
    await expect(db['T0']!.create({ name: 'x' })).rejects.toThrow(
      'it needs more generated records than can be counted, but maxGenerated is 5'
    )
    expect(create).not.toHaveBeenCalled()
  })

  it('applies to each record of generate() by itself', async () => {
    const { db, stored } = open(doubling(1), { maxGenerated: 2 })
    const generate = db['generate'] as unknown as (options: object) => Promise<unknown>
    await generate({ type: 'T0', data: { name: 'x' }, count: 3 })
    expect(await stored()).toBe(9)
  })

  it('is refused by createEntityOperations(), which has no limit', async () => {
    const schema = parseSchema(doubling(1))
    const provider = createMemoryProvider()
    setProvider(provider)
    const operations = createEntityOperations<{ name: string }>(
      'T0',
      schema.entities.get('T0')!,
      schema
    )
    const create = operations.create as (...args: unknown[]) => Promise<unknown>
    const options = { maxGenerated: 5 }
    await expect(create({ name: 'x' }, options)).rejects.toThrow('has no maxGenerated')
    await expect(create('x', { name: 'x' }, options)).rejects.toThrow('has no maxGenerated')
    expect(await provider.list('T0')).toEqual([])
  })

  it('counts what draft() and resolve() generate', async () => {
    const { db, stored } = open(doubling(2), { maxGenerated: 5 })
    const draft = await db['T0']!.draft!({ name: 'x' })
    await expect(db['T0']!.resolve!(draft)).rejects.toThrow('maxGenerated')
    expect(await stored()).toBe(0)
  })

  it.each([-1, 1.5, NaN, Infinity, '3'])('refuses a limit of %s', async (maxGenerated) => {
    const wrong = { maxGenerated } as { maxGenerated: number }
    expect(() => DB({ A: { name: 'string' } }, wrong)).toThrow('maxGenerated must be')
    const { db, stored } = open({ A: { name: 'string' } })
    await expect(db['A']!.create({ name: 'a' }, wrong)).rejects.toThrow('maxGenerated must be')
    expect(await stored()).toBe(0)
  })
})

describe('maxGenerated in a cascade', () => {
  const schema: DatabaseSchema = {
    Company: { name: 'string', teams: ['->Team'], offices: ['->Office'] },
    Team: { name: 'string', people: ['->Person'] },
    Person: { name: 'string' },
    Office: { name: 'string' },
  }

  it('undoes everything when it is reached', async () => {
    const { db, stored } = open(schema, { maxGenerated: 2 })
    const create = (maxGenerated?: number) =>
      db['Company']!.create(
        { name: 'c' },
        { cascade: true, ...(maxGenerated !== undefined && { maxGenerated }) }
      )
    await expect(create()).rejects.toThrow(/Office.*maxGenerated/)
    expect(await stored()).toBe(0)
    await create(3)
    expect(await stored()).toBe(4)
  })

  it('keeps what is within the limit with stopOnError: false', async () => {
    const { db, stored } = open(schema)
    const company = await db['Company']!.create(
      { name: 'c' },
      { cascade: true, stopOnError: false, maxGenerated: 2 }
    )
    expect(company['$errors']).toEqual([
      expect.objectContaining({
        field: 'offices',
        error: expect.stringContaining('maxGenerated'),
      }),
    ])
    expect(await stored()).toBe(3)
  })
})
