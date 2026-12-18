import { describe, expect, it, vi } from 'vitest'
import { DB, createMemoryProvider } from '../src/index.js'

describe('Batch relationship loading', () => {
  it('preserves embedded JSON with entity markers without fetching it', async () => {
    const provider = createMemoryProvider()
    const embedded = { $type: 'User', $id: 'u', name: 'Embedded' }
    await provider.create('User', 'u', { name: 'Stored' })
    await provider.create('Book', 'b', { author: 'u', meta: embedded, history: [embedded] })
    const { db } = DB(
      { User: { name: 'string' }, Book: { author: '->User', meta: 'json', history: 'json' } },
      { provider }
    )
    const get = vi.spyOn(provider, 'get')
    expect(await db.Book.list().map(({ meta, history }) => [meta, history])).toEqual([
      [embedded, [embedded]],
    ])
    expect(get).not.toHaveBeenCalled()
  })

  it.each([
    { posts: 3, authors: 1 },
    { posts: 50, authors: 1 },
    { posts: 100, authors: 10 },
  ])('looks up each of $authors authors once for $posts posts', async ({ posts, authors }) => {
    const provider = createMemoryProvider()
    const db = DB(
      {
        Post: { title: 'string', author: '->Author' },
        Author: { name: 'string' },
      } as const,
      { provider }
    )
    const ids = Array.from({ length: authors }, (_, i) => String(i))
    for (const id of ids) await provider.create('Author', id, { name: 'Author ' + id })
    for (let i = 0; i < posts; i++) {
      await provider.create('Post', String(i), { title: 'Post ' + i, author: String(i % authors) })
    }

    const rows = await db.Post.list()
    const get = vi.spyOn(provider, 'get')
    expect(await rows.map((post) => post.author.name)).toEqual(
      Array.from({ length: posts }, (_, i) => 'Author ' + (i % authors))
    )
    expect(get.mock.calls).toEqual(ids.map((id) => ['Author', id]))
  })

  async function orderFixture() {
    const provider = createMemoryProvider()
    const db = DB(
      {
        Order: { amount: 'number', customer: '->Customer', product: '->Product' },
        Customer: { name: 'string', address: '->Address' },
        Address: { city: 'string' },
        Product: { name: 'string' },
      } as const,
      { provider }
    )
    await provider.create('Address', 'hq', { city: 'NYC' })
    await provider.create('Customer', 'alice', { name: 'Alice', address: 'hq' })
    await provider.create('Customer', 'bob', { name: 'Bob', address: 'hq' })
    await provider.create('Product', 'widget', { name: 'Widget' })
    for (const amount of [100, 50, 200]) {
      const customer = amount === 50 ? 'bob' : 'alice'
      await provider.create('Order', String(amount), { amount, customer, product: 'widget' })
    }
    return { orders: db.Order.list(), get: vi.spyOn(provider, 'get') }
  }

  it('loads multiple relationships independently', async () => {
    const { orders, get } = await orderFixture()
    const rows = await orders
    expect(await rows.map((row) => [row.customer.name, row.product.name])).toEqual([
      ['Alice', 'Widget'],
      ['Bob', 'Widget'],
      ['Alice', 'Widget'],
    ])
    expect(get).toHaveBeenCalledTimes(3)
  })

  it('projects a related record without fetching its nested or sibling relationships', async () => {
    const { orders, get } = await orderFixture()
    const projected = await orders.map((row) => ({ amount: row.amount, customer: row.customer }))
    expect(projected).toMatchObject([
      { amount: 100, customer: { name: 'Alice' } },
      { amount: 50, customer: { name: 'Bob' } },
      { amount: 200, customer: { name: 'Alice' } },
    ])
    expect(get.mock.calls.map(([type]) => type)).toEqual(['Customer', 'Customer'])
  })

  it('deduplicates a nested relationship shared by distinct customers', async () => {
    const { orders, get } = await orderFixture()
    expect(await orders.map((row) => row.customer.address.city)).toEqual(['NYC', 'NYC', 'NYC'])
    expect(get.mock.calls.map(([type]) => type)).toEqual(['Customer', 'Customer', 'Address'])
  })

  it('filters rows before resolving references', async () => {
    const { orders, get } = await orderFixture()
    const large = orders.filter((row) => row.amount >= 100)
    expect(await large.map((row) => row.customer.name)).toEqual(['Alice', 'Alice'])
    expect(get).toHaveBeenCalledTimes(1)
  })

  it('limits rows before resolving references', async () => {
    const { orders, get } = await orderFixture()
    expect(await orders.limit(1).map((row) => row.customer.name)).toEqual(['Alice'])
    expect(get).toHaveBeenCalledTimes(1)
  })

  it('distinguishes absent, missing and present assignees', async () => {
    const provider = createMemoryProvider()
    const db = DB(
      { Task: { title: 'string', assignee: '->User?' }, User: { name: 'string' } } as const,
      { provider }
    )
    await provider.create('User', 'bob', { name: 'Bob' })
    await provider.create('Task', 'one', { title: 'Unassigned' })
    await provider.create('Task', 'two', { title: 'Missing', assignee: 'absent' })
    await provider.create('Task', 'three', { title: 'Assigned', assignee: 'bob' })
    const rows = await db.Task.list()
    expect(await rows.map((row) => row.assignee)).toEqual([
      null,
      null,
      expect.objectContaining({ name: 'Bob' }),
    ])
    expect(await rows.map((row) => row.assignee ?? 'Nobody')).toEqual([
      'Nobody',
      'Nobody',
      expect.objectContaining({ name: 'Bob' }),
    ])
  })

  it('preserves order and empty member lists across projects', async () => {
    const provider = createMemoryProvider()
    const db = DB({ Project: { members: ['->User'] }, User: { name: 'string' } } as const, {
      provider,
    })
    await provider.create('User', 'alice', { name: 'Alice' })
    await provider.create('User', 'bob', { name: 'Bob' })
    await provider.create('Project', 'first', { members: ['bob', 'alice'] })
    await provider.create('Project', 'empty', { members: [] })
    await provider.create('Project', 'single', { members: ['alice'] })
    const projects = await db.Project.list()
    const get = vi.spyOn(provider, 'get')
    expect(await projects.map((p) => p.members.map((user) => user.name))).toEqual([
      ['Bob', 'Alice'],
      [],
      ['Alice'],
    ])
    expect(get).toHaveBeenCalledTimes(2)
  })

  it('propagates an error from the callback with the loaded record', async () => {
    const { orders } = await orderFixture()
    await expect(
      orders.map((row) => {
        if (row.customer.name === 'Bob') throw new Error('Test error')
        return row.amount
      })
    ).rejects.toThrow('Test error')
  })
})
