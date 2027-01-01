import { describe, expect, expectTypeOf, it } from 'vitest'
import { createContext } from 'digital-objects/context'
import { databaseContext } from '../src/context-extension.js'
import { createMemoryProvider } from '../src/memory-provider.js'
import { DB } from '../src/schema.js'

describe('databaseContext', () => {
  it('keeps the caller-selected database and its schema isolated across contexts', async () => {
    const schema = { Order: { status: 'string' } } as const
    const first = createMemoryProvider()
    const second = createMemoryProvider()
    await first.create('Order', '1', { status: 'shipped' })
    await second.create('Order', '1', { status: 'pending' })

    const selected = DB(schema, { provider: first })
    const $ = createContext(databaseContext(selected))
    const other = createContext(databaseContext(DB(schema, { provider: second })))
    const { db } = $
    expect(db).toBe(selected)
    expectTypeOf(db).toEqualTypeOf<typeof selected>()
    expect(await db.Order.list()).toMatchObject([{ status: 'shipped' }])
    expect(await other.db.Order.list()).toMatchObject([{ status: 'pending' }])
  })

  it('rejects missing instances without resolving a fallback provider', () => {
    expect(() => Reflect.apply(databaseContext, undefined, [])).toThrow(/instance/)
  })
})
