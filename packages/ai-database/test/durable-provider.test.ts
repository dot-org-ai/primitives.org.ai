import { assert, describe, expect, test, vi } from 'vitest'
import { sortsRecords } from './sort-order.js'
import { createUndoSuite } from './undo-suite.js'
import { DB, createEntityOperations, createMemoryProvider, setProvider } from '../src/index.js'
import { createRequestLoader, clearRequestLoader, loadEntity } from '../src/dataloader.js'
import {
  createDurableProvider,
  entityRef,
  type DurableClient,
  type DurableAnswer,
  type SnapshotOptions,
} from '../src/durable.js'
import { sealVersion, ZERO, type Command, type Version } from 'digital-objects/durable-contract'

const scope = {
  tenant: 'shop',
  env: 'test',
  ns: 'prints.example/gallery',
  branch: 'main',
  variant: 'A',
}
const route = { ...scope, owner: 'one', gen: 1, epoch: 1, obj: 'a'.repeat(64) }
const order = { act: 'purchase-8', step: 1, key: 'web-8', order: 'o:8' }
const initial = sealVersion({
  ...route,
  prev: ZERO,
  seq: '1',
  ts: 1,
  actor: 'user',
  session: 's',
  act: 'setup',
  step: 0,
  type: 'Edition',
  id: 'last',
  event: 'create',
  source: 'test',
  rels: [],
  deleted: 0,
  data: '{"remaining":1,"next":40}',
  content: '',
})
const about = { ...initial, verb: 'about', ref: entityRef('Edition', 'last') }

// A structural transport spy, independent from the real SQLite Worker's tests.
function fixture(firstRows?: DurableAnswer['rows']) {
  let current: Version | null = initial
  const writes: Omit<Command, 'actor' | 'session'>[] = []
  const reads: SnapshotOptions[] = []
  const client: DurableClient = {
    owner(s, owner) {
      expect(s).toEqual(scope)
      expect(owner).toBe(route.owner)
      return {
        async get() {
          return current
        },
        async mutate(command) {
          writes.push(command)
          const { act, key, step, type, id, event } = command
          const prev = current
          const seq = String(Number(prev?.seq ?? 0) + 1)
          current = sealVersion({
            ...route,
            actor: 'user',
            session: 's',
            source: 'test',
            act,
            step,
            type,
            id,
            event,
            seq,
            ts: Number(seq),
            prev: prev?.digest ?? ZERO,
            rels: command.rels ?? [],
            deleted: command.deleted ?? 0,
            data: command.data ?? prev?.data ?? '{}',
            content: '',
          })
          return {
            ...route,
            seq,
            digest: current.digest,
            act,
            key,
            step,
            inputHash: ZERO,
            result: {},
          }
        },
      }
    },
    async query(scopes, query, options = {}) {
      expect(scopes).toEqual([scope])
      reads.push(options)
      if (firstRows && reads.length === 1) {
        return { pins: [{ scope, commit: 'first', heads: [initial] }], rows: firstRows }
      }
      const rows = query.kind === 'outgoing' || query.kind === 'incoming' ? [about] : [initial]
      return { pins: [{ scope, commit: 'v1', heads: [initial] }], rows }
    },
  }
  return {
    client,
    writes,
    reads,
    setCurrent(row: Version | null) {
      current = row
    },
    provider: createDurableProvider({ client, scope, route: () => 'one' }),
  }
}

describe('scoped provider', () => {
  test('DB uses the injected provider for CRUD even with a global provider and an unrelated loader', async () => {
    const { provider, writes, setCurrent } = fixture()
    setCurrent(null)
    const global = createMemoryProvider()
    await global.create('Edition', 'last', { remaining: 99, next: 7 })
    setProvider(global)
    createRequestLoader(global)
    try {
      const { db } = DB({ Edition: { remaining: 'number', next: 'number' } }, { provider })
      const created = await db.Edition.create('last', { remaining: 1, next: 40 })
      expect(created).toMatchObject({ $type: 'Edition', $id: 'last', remaining: 1 })
      expect(writes[0]).toMatchObject({ expected: '0', type: 'Edition', id: 'last' })
      expect(await loadEntity(provider, 'Edition', 'last')).toMatchObject({ remaining: 1 })
      expect(await db.Edition.get('last')).toMatchObject({ remaining: 1 })
      expect(await db.Edition.update('last', { remaining: 0 })).toMatchObject({
        next: 40,
        remaining: 0,
      })
      expect(writes[1]!.expected).toBe('1')
      expect(await db.Edition.delete('last')).toBe(true)
      expect(writes[2]).toMatchObject({ deleted: 1, expected: '2' })
      expect(await db.Edition.get('last')).toBeNull()
      expect(await global.get('Edition', 'last')).toMatchObject({ remaining: 99 })
    } finally {
      clearRequestLoader()
    }
  })

  test('lazy relation, batched relation and tagged queries stay on their instance', async () => {
    const left = createMemoryProvider()
    const right = createMemoryProvider()
    for (const [provider, name] of [
      [left, 'alice'],
      [right, 'bob'],
    ] as const) {
      await provider.create('User', 'same', { name })
      await provider.create('Book', 'same', { author: 'same' })
    }
    setProvider(right)
    const schema = { User: { name: 'string' }, Book: { author: 'User.books' } } as const
    const a = DB(schema, { provider: left }).db
    const b = DB(schema, { provider: () => right }).db
    const [bookA, bookB] = await Promise.all([a.Book.get('same'), b.Book.get('same')])
    expect(await bookA!.author).toMatchObject({ name: 'alice' })
    expect(await bookB!.author).toMatchObject({ name: 'bob' })
    const book = a.Book.get('same')
    expect(await Reflect.get(book, 'author').name).toBe('alice')
    const names = a.Book.list().map((book) => book.author.name)
    expect(await names).toEqual(['alice'])
    expect(await names.map((name) => name + '!')).toEqual(['alice!'])
    const books = await a.Book.list()
    expect(await books.map((book) => book.author.name)).toEqual(['alice'])
    const users = createEntityOperations('User', a.$schema.entities.get('User')!, a.$schema)
    expect(await users.get('same')).toMatchObject({ name: 'alice' })
    const reply = await a.User`show all`
    expect(reply.results[0]).toMatchObject({ name: 'alice' })
  })

  test('reservation retries preserve the exact caller action, step and order', async () => {
    const { provider, writes } = fixture()
    await provider.reserve('Edition', 'last', order)
    await provider.reserve('Edition', 'last', order)
    expect(writes[0]).toEqual(writes[1])
    expect(writes[0]).toMatchObject({
      event: 'reserve',
      key: order.key,
      step: 1,
      reserve: { order: 'o:8' },
    })
  })

  test('batch loading combines nested relation paths across records on the same provider', async () => {
    const provider = createMemoryProvider()
    await provider.create('City', 'A', { name: 'Austin' })
    await provider.create('City', 'B', { name: 'Boston' })
    await provider.create('Route', 'trip', { origin: 'A', destination: 'B' })
    await provider.create('Driver', 'd', { route: 'trip' })
    for (const id of ['1', '2']) await provider.create('Ride', id, { driver: 'd' })
    const { db } = DB(
      {
        City: { name: 'string' },
        Route: { origin: '->City', destination: '->City' },
        Driver: { route: '->Route' },
        Ride: { driver: '->Driver' },
      } as const,
      { provider }
    )
    const cities = await db.Ride.list().map(({ driver }, index) =>
      index ? driver.route.destination.name : driver.route.origin.name
    )
    expect(cities).toEqual(['Austin', 'Boston'])
  })

  test('batches each typed ID once when union targets share a local ID', async () => {
    const provider = createMemoryProvider()
    await provider.create('User', 'same', { name: 'Alice' })
    await provider.create('Agent', 'same', { name: 'Rover' })
    for (const [id, owner$matchedType] of ['User', 'Agent', 'Agent'].entries()) {
      await provider.create('Book', String(id), { owner: 'same', owner$matchedType })
    }
    const { db } = DB(
      { User: { name: 'string' }, Agent: { name: 'string' }, Book: { owner: '->User|Agent' } },
      { provider }
    )
    const get = vi.spyOn(provider, 'get')
    const owners = await db.Book.list().map((book) => book.owner)
    expect(owners).toMatchObject([{ name: 'Alice' }, { name: 'Rover' }, { name: 'Rover' }])
    expect(get).toHaveBeenCalledTimes(2)
  })

  test('only declared members can direct lazy and batched relation reads', async () => {
    const provider = createMemoryProvider()
    await provider.create('User', 'u', { name: 'Alice' })
    await provider.create('Editor', 'u', { name: 'Other' })
    await provider.create('Book', 'b', {
      owner: 'u',
      owner$matchedType: 'Editor',
      authors: ['u', 'u'],
      authors$matchedTypes: ['Editor', 'Agent'],
    })
    const { db } = DB(
      {
        User: { name: 'string' },
        Agent: { name: 'string' },
        Editor: { name: 'string' },
        Book: { owner: '->User|Agent', authors: ['->User|Agent'] },
      } as const,
      { provider }
    )
    const book = await db.Book.get('b')
    const get = vi.spyOn(provider, 'get')
    expect(await book!.owner).toMatchObject({ name: 'Alice' })
    expect(await book!.authors).toMatchObject([{ name: 'Alice' }])
    expect(await db.Book.list().map((b) => [b.owner.name, b.authors.map((a) => a.name)])).toEqual([
      ['Alice', ['Alice']],
    ])
    expect(get).not.toHaveBeenCalledWith('Editor', 'u')
  })

  test('resolves older union rows without a matched type in declaration order for lazy and batch reads', async () => {
    const provider = createMemoryProvider()
    await provider.create('Agent', 'same', { name: 'Rover' })
    await provider.create('Book', 'b', { owner: 'same', authors: ['same'] })
    const db = DB(
      {
        User: { name: 'string' },
        Agent: { name: 'string' },
        Book: { owner: '->User|Agent', authors: ['->User|Agent'] },
      } as const,
      { provider }
    )
    const book = await db.Book.get('b')
    expect(await book!.owner).toMatchObject({ name: 'Rover' })
    expect(await book!.authors).toMatchObject([{ name: 'Rover' }])
    const get = vi.spyOn(provider, 'get')
    expect(await db.Book.list().map((b) => [b.owner.name, b.authors[0]?.name])).toEqual([
      ['Rover', 'Rover'],
    ])
    expect(get).toHaveBeenCalledTimes(2)
    await provider.create('User', 'same', { name: 'Alice' })
    expect(await db.Book.list().map((b) => b.owner.name)).toEqual(['Alice'])
  })

  test('leaves an untyped forward ID open until a declared target exists', async () => {
    const provider = createMemoryProvider()
    const db = DB(
      { User: { name: 'string' }, Agent: { name: 'string' }, Book: { owner: '->User|Agent' } },
      { provider }
    )
    await db.Book.create('b', { owner: 'future' })
    expect(await provider.get('Book', 'b')).not.toHaveProperty('owner$matchedType')
    await provider.create('Agent', 'future', { name: 'Rover' })
    const book = await db.Book.get('b')
    expect(await book!.owner).toMatchObject({ name: 'Rover' })
    expect(await db.Book.list().map((b) => b.owner)).toMatchObject([{ name: 'Rover' }])
  })

  test.each([true, false])(
    'retains the recorded union member on create when the target exists: %s',
    async (exists) => {
      const provider = createMemoryProvider()
      if (exists) await provider.create('Agent', 'same', { name: 'Rover' })
      await provider.create('User', 'same', { name: 'Alice' })
      const db = DB(
        {
          User: { name: 'string' },
          Agent: { name: 'string' },
          Book: { owner: '->User|Agent', authors: ['->User|Agent'] },
        },
        { provider }
      )
      const data = {
        owner: 'same',
        owner$matchedType: 'Agent',
        authors: ['same'],
        authors$matchedTypes: ['Agent'],
      }
      const books = createEntityOperations<typeof data>(
        'Book',
        db.$schema.entities.get('Book')!,
        db.$schema
      )
      await db.Book.create('b', data)
      await books.create('standalone', data)
      const rover = expect.objectContaining({ name: 'Rover' })
      for (const id of ['b', 'standalone']) {
        expect(await provider.get('Book', id)).toMatchObject(data)
        const book = await db.Book.get(id)
        expect(await book!.owner).toEqual(exists ? rover : null)
        expect(await book!.authors).toEqual(exists ? [rover] : [])
      }
    }
  )

  test('retains matched types on nested batch loads for single and array fields', async () => {
    const provider = createMemoryProvider()
    await provider.create('User', 'same', { name: 'Alice' })
    await provider.create('Agent', 'same', { name: 'Rover' })
    await provider.create('Book', 'b', {
      owner: 'same',
      owner$matchedType: 'Agent',
      authors: ['same', 'same'],
      authors$matchedTypes: ['Agent', 'User'],
    })
    await provider.create('Note', 'n', { book: 'b' })
    const { db } = DB(
      {
        User: { name: 'string' },
        Agent: { name: 'string' },
        Book: { owner: '->User|Agent', authors: ['->User|Agent'] },
        Note: { book: '->Book' },
      } as const,
      { provider }
    )
    expect(await db.Note.list().map((n) => n.book.owner.name)).toEqual(['Rover'])
    expect(await db.Note.list().map((n) => n.book.authors[0]!.name)).toEqual(['Rover'])
  })

  test('resolves a typed union by index and as a whole, preserving empty and absent relations', async () => {
    const provider = createMemoryProvider()
    await provider.create('User', 'same', { name: 'Alice' })
    await provider.create('Agent', 'same', { name: 'Rover' })
    await provider.create('Team', 'both', {
      members: ['same', 'same', 'missing'],
      members$matchedTypes: ['User', 'Agent', 'User'],
    })
    await provider.create('Team', 'empty', { members: [] })
    await provider.create('Team', 'absent', {})
    const { db } = DB(
      {
        User: { name: 'string' },
        Agent: { name: 'string' },
        Team: { members: ['->User|Agent'] },
      } as const,
      { provider }
    )
    const team = await db.Team.get('both')
    const members = Reflect.get(team!, 'members')
    expect(Array.isArray(members)).toBe(true)
    expect(String(members[1])).toBe('same')
    expect(await members[1]).toMatchObject({ name: 'Rover', $matchedType: 'Agent' })
    expect(await members[2]).toBeNull()
    expect(await members).toMatchObject([
      { name: 'Alice', $matchedType: 'User' },
      { name: 'Rover', $matchedType: 'Agent' },
    ])
    const related = vi.spyOn(provider, 'related')
    expect(await (await db.Team.get('empty'))!.members).toEqual([])
    expect(related).not.toHaveBeenCalled()
    expect(await (await db.Team.get('absent'))!.members).toEqual([])
    expect(related).toHaveBeenCalledWith('Team', 'absent', 'members')
  })

  test('preserves nested references across chained and awaited projections at one commit', async () => {
    const { provider, client } = fixture()
    const pins = [{ scope, commit: 'v1', heads: [initial] }]
    const note = { ...initial, type: 'Note', id: 'n', data: '{"book":"b"}' }
    const book = { ...initial, type: 'Book', id: 'b', data: '{"edition":"last"}' }
    const query = vi.spyOn(client, 'query').mockImplementation(async (_, request) => ({
      pins,
      rows: [request.type === 'Note' ? note : request.type === 'Book' ? book : initial],
    }))
    const db = DB(
      {
        Note: { book: '->Book' },
        Book: { edition: '->Edition' },
        Edition: { remaining: 'number' },
      } as const,
      { provider: provider.snapshot() }
    )
    const books = db.Note.list().map((note) => note.book)
    const [projected] = await books
    expect(query).toHaveBeenCalledTimes(2)
    expect(await books.map((book) => book.edition.remaining)).toEqual([1])
    expect(await projected!.edition).toMatchObject({ remaining: 1 })
    expect(query.mock.calls.slice(1).map(([, , options]) => options)).toEqual(
      Array.from({ length: 3 }, () => ({ asOf: ['v1'] }))
    )
  })

  test('projects only the requested edge-backed relation at the pinned commit', async () => {
    const { provider, client } = fixture()
    const pins = [{ scope, commit: 'v1', heads: [initial] }]
    const stored = { ...initial, id: 'stored', data: '{"remaining":2,"about":["last"]}' }
    const query = vi.spyOn(client, 'query').mockResolvedValueOnce({ pins, rows: [initial, stored] })
    const db = DB(
      { Edition: { remaining: 'number', about: ['->Edition'], other: ['->Edition'] } } as const,
      { provider: provider.snapshot() }
    )
    const editions = db.Edition.list()
    expect(await editions.map((edition) => edition.remaining)).toEqual([1, 2])
    expect(query).toHaveBeenCalledOnce()
    expect(
      await editions.map((edition) =>
        edition.$id === 'last' ? edition.about[0]?.remaining : edition.remaining
      )
    ).toEqual([1, 2])
    expect(query.mock.calls.slice(1)).toEqual([
      [[scope], { kind: 'outgoing', type: 'Edition', id: 'last', verb: 'about' }, { asOf: ['v1'] }],
      [[scope], { kind: 'point', type: 'Edition', id: 'last' }, { asOf: ['v1'] }],
    ])
  })

  test('hydrates an edge-only union member and its nested reference at the same commit', async () => {
    const { provider, client } = fixture()
    const pins = [{ scope, commit: 'v1', heads: [initial] }]
    const edge = { ...about, verb: 'members', ref: entityRef('Agent', 'agent') }
    const agent = { ...initial, type: 'Agent', id: 'agent', data: '{"edition":"last"}' }
    const query = vi
      .spyOn(client, 'query')
      .mockResolvedValueOnce({ pins, rows: [initial] })
      .mockResolvedValueOnce({ pins, rows: [edge] })
      .mockResolvedValueOnce({ pins, rows: [agent] })
    const db = DB(
      {
        Edition: { members: ['->User|Agent'], remaining: 'number' },
        User: { name: 'string' },
        Agent: { edition: '->Edition' },
      } as const,
      { provider: provider.snapshot() }
    )
    const edition = await db.Edition.get('last')
    const [member] = await edition!.members
    assert(member?.$type === 'Agent')
    expect(await member.edition).toMatchObject({ $id: 'last', remaining: 1 })
    expect(member).toMatchObject({ $matchedType: 'Agent' })
    expect(query.mock.calls.slice(1).map(([, , options]) => options)).toEqual(
      Array.from({ length: 3 }, () => ({ asOf: ['v1'] }))
    )
    query
      .mockResolvedValueOnce({ pins, rows: [initial] })
      .mockResolvedValueOnce({ pins, rows: [edge] })
      .mockResolvedValueOnce({ pins, rows: [agent] })
    const nested = await db.Edition.list().map(({ members }) =>
      members.map((item) => (item.$type === 'Agent' ? item.edition.remaining : item.name))
    )
    expect(nested).toEqual([[1]])
    expect(query.mock.calls.slice(4).map(([, , options]) => options)).toEqual(
      Array.from({ length: 4 }, () => ({ asOf: ['v1'] }))
    )
  })

  test('projects each stored union member using its own type and only its chosen relation', async () => {
    const provider = createMemoryProvider()
    await provider.create('Team', 't', {
      members: ['same', 'same', 'same'],
      members$matchedTypes: ['User', 'Agent', 'Agent'],
    })
    await provider.create('User', 'same', { name: 'Alice', edition: 'unused' })
    await provider.create('Agent', 'same', { edition: 'last' })
    await provider.create('Edition', 'last', { remaining: 1 })
    const db = DB(
      {
        Team: { members: ['->User|Agent'] },
        User: { name: 'string', edition: '->Edition' },
        Agent: { edition: '->Edition' },
        Edition: { remaining: 'number' },
      } as const,
      { provider }
    )
    const get = vi.spyOn(provider, 'get')
    const values = await db.Team.list().map(({ members }) =>
      members.map((item) => (item.$type === 'User' ? item.name : item.edition.remaining))
    )
    expect(values).toEqual([['Alice', 1, 1]])
    expect(get.mock.calls).toEqual([
      ['User', 'same'],
      ['Agent', 'same'],
      ['Edition', 'last'],
    ])
  })

  test('marks the actual type of a singular inverse union', async () => {
    const provider = createMemoryProvider()
    await provider.create('Edition', 'e', {})
    await provider.create('Agent', 'a', {})
    await provider.relate('Agent', 'a', 'editions', 'Edition', 'e')
    const db = DB(
      {
        Edition: { owner: '<-User|Agent' },
        User: { editions: ['->Edition'] },
        Agent: { editions: ['->Edition'] },
      } as const,
      { provider }
    )
    const edition = await db.Edition.get('e')
    expect(await edition!.owner).toMatchObject({ $type: 'Agent', $matchedType: 'Agent' })
  })

  test('filters undeclared edge types and keeps the default for untyped edges', async () => {
    const provider = createMemoryProvider()
    await provider.create('Team', 't', {})
    vi.spyOn(provider, 'related').mockResolvedValue([
      { $id: 'same', $type: 'Editor' },
      { $id: 'same', $type: 'Agent' },
      { $id: 'legacy' },
    ])
    const db = DB(
      { Team: { members: ['->User|Agent'] }, User: {}, Agent: {}, Editor: {} } as const,
      { provider }
    )
    const team = await db.Team.get('t')
    const expected = [
      { $id: 'same', $matchedType: 'Agent' },
      { $id: 'legacy', $matchedType: 'User' },
    ]
    expect(await team!.members).toMatchObject(expected)
    expect(await db.Team.list().map((row) => row.members)).toMatchObject([expected])
  })

  test('checks both type and ID on singular inverse edges', async () => {
    const provider = createMemoryProvider()
    await provider.create('Edition', 'same', {})
    await provider.create('User', 'same', {})
    await provider.create('Agent', 'a', {})
    await provider.relate('Agent', 'a', 'items', 'User', 'same')
    const db = DB(
      {
        Edition: { owner: '<-Agent' },
        User: { owner: '<-Agent' },
        Agent: { items: ['->Edition|User'] },
      } as const,
      { provider }
    )
    expect(await (await db.Edition.get('same'))!.owner).toBeNull()
    expect(await db.User.list().map((row) => row.owner)).toMatchObject([{ $id: 'a' }])
    vi.spyOn(provider, 'related').mockResolvedValue([{ $id: 'same' }])
    expect(await (await db.Edition.get('same'))!.owner).toMatchObject({ $id: 'a' })
    expect(await (await db.User.get('same'))!.owner).toBeNull()
  })

  test('inverse lists honor recorded union types and resolve older IDs in declaration order', async () => {
    const provider = createMemoryProvider()
    await provider.create('Edition', 'same', {})
    await provider.create('User', 'same', {})
    await provider.create('User', 'only', {})
    await provider.create('Book', 'typed', { owner: 'same', owner$matchedType: 'User' })
    await provider.create('Book', 'legacy', { owner: 'same' })
    await provider.create('Book', 'secondary', { owner: 'only' })
    const db = DB(
      {
        Edition: { books: ['<-Book'] },
        User: { books: ['<-Book'] },
        Book: { owner: '->Edition|User' },
      } as const,
      { provider }
    )
    expect(await (await db.Edition.get('same'))!.books).toMatchObject([{ $id: 'legacy' }])
    const get = vi.spyOn(provider, 'get')
    expect(await db.User.list().map((row) => row.books.map((book) => book.$id))).toEqual([
      ['typed'],
      ['secondary'],
    ])
    expect(get.mock.calls).toEqual([
      ['Edition', 'same'],
      ['Edition', 'only'],
    ])
  })

  test('async projections expose only the final result or callback error', async () => {
    const provider = createMemoryProvider()
    await provider.create('User', 'u', { name: 'Alice' })
    await provider.create('Book', 'b', { author: 'u' })
    const db = DB({ Book: { author: '->User' }, User: { name: 'string' } } as const, { provider })
    const books = db.Book.list()
    const names = await books.map(async (book) => book.author.name)
    expect(await Promise.all(names)).toEqual(['Alice'])
    const failure = Error('callback failed')
    const results = await books.map(async (book) => {
      if (book.author.name === 'Alice') throw failure
    })
    await expect(Promise.all(results)).rejects.toBe(failure)
  })

  test('pins caller generations per owner across retries and rejects stale mutations or receipts', async () => {
    const calls: [string, number | undefined][] = []
    const generations = { one: 2 }
    let active = 2
    let staleReply = false
    const client: DurableClient = {
      owner(_scope, owner) {
        return {
          async get() {
            const { schema: _schema, h: _h, digest: _digest, ...fields } = initial
            return sealVersion({ ...fields, owner, gen: active })
          },
          async mutate(cmd, generation) {
            calls.push([owner, generation])
            if (generation !== (owner === 'one' ? active : 1)) throw Error('stale_generation')
            return {
              ...initial,
              owner,
              gen: staleReply ? 1 : generation,
              key: cmd.key,
              act: cmd.act,
              step: cmd.step,
              inputHash: ZERO,
              result: {},
            }
          },
        }
      },
      async query() {
        throw Error('unexpected_query')
      },
    }
    const options = {
      client,
      scope,
      route: (_: string, id: string) => (id === 'last' ? 'one' : 'two'),
      generations,
    }
    const pinned = createDurableProvider(options)
    generations.one = 3
    const reserve = () => pinned.reserve('Edition', 'last', order)
    expect((await reserve()).gen).toBe(2)
    expect((await reserve()).gen).toBe(2)
    expect((await pinned.reserve('Edition', 'other', order)).gen).toBe(1)
    expect(calls).toEqual([
      ['one', 2],
      ['one', 2],
      ['two', 1],
    ])
    staleReply = true
    await expect(reserve()).rejects.toThrow('stale_generation')
    staleReply = false
    active = 3
    await expect(reserve()).rejects.toThrow('stale_generation')
    await expect(pinned.update('Edition', 'last', { remaining: 0 })).rejects.toThrow(
      'stale_generation'
    )
    await expect(pinned.delete('Edition', 'last')).rejects.toThrow('stale_generation')
    await expect(pinned.link('Edition', 'last', 'about', 'target')).rejects.toThrow(
      'stale_generation'
    )
    expect(calls).toHaveLength(5)
    const current = createDurableProvider(options)
    expect((await current.reserve('Edition', 'last', order)).gen).toBe(3)
    for (const gen of [0, -1, 1.5, 2 ** 32, NaN]) {
      expect(() => createDurableProvider({ ...options, generations: { one: gen } })).toThrow(
        'invalid_generation'
      )
    }
  })

  test('relation deltas round-trip typed IDs separately from opaque and URL refs', async () => {
    const { provider, writes } = fixture()
    const args = ['Edition', 'last', 'about', 'Article', 'user:1/a'] as const
    await provider.relate(...args)
    await provider.unrelate(...args)
    await provider.link('Edition', 'last', 'ref', 'https://schema.org.ai/Dataset')
    const edge = { verb: 'about', ref: 'entity:Article:user%3A1%2Fa' }
    expect(writes[0]!.rels).toEqual([{ ...edge, deleted: 0 }])
    expect(writes[1]!.rels).toEqual([{ ...edge, deleted: 1 }])
    expect(writes[2]!.rels![0]!.ref).toBe('https://schema.org.ai/Dataset')
  })

  test('a single pin covers concurrent queries, subsequent relations and typed DB reads', async () => {
    const { provider, reads } = fixture()
    await expect(provider.list('Edition')).rejects.toThrow('snapshot_required')
    const pinned = provider.snapshot({ atLeast: [initial] })
    const { db } = DB({ Edition: { remaining: 'number', next: 'number' } }, { provider: pinned })
    const [entries, targets] = await Promise.all([
      pinned.list('Edition'),
      pinned.related('Edition', 'last', 'about'),
    ])
    expect(entries).toEqual(targets)
    expect(await db.Edition.find({ remaining: 1 })).toMatchObject([{ $id: 'last' }])
    expect(reads[0]).toEqual({ atLeast: [initial] })
    expect(reads.slice(1)).toEqual(Array.from({ length: 3 }, () => ({ asOf: ['v1'] })))
    await expect(pinned.reserve('Edition', 'last', order)).rejects.toThrow('read_only_snapshot')
    await expect(pinned.list('Edition', { where: { next: { gt: 39 } } })).rejects.toThrow(
      'unsupported_predicate'
    )
  })

  test('never forwards a proof from another tenant to the projection', async () => {
    const { provider, reads } = fixture()
    const pinned = provider.snapshot({ atLeast: [{ ...initial, tenant: 'another' }] })
    await expect(pinned.get('Edition', 'last')).rejects.toThrow('scope_mismatch')
    expect(reads).toEqual([])
  })

  test('requires the original receipt on later reads even when the commit name matches', async () => {
    const { provider, client, reads } = fixture()
    const receipt = await provider.reserve('Edition', 'last', order)
    const snapshot = provider.snapshot({ atLeast: [receipt] })
    vi.spyOn(client, 'query').mockResolvedValueOnce({
      pins: [{ scope, commit: 'v1', heads: [receipt] }],
      rows: [{ ...initial, ...receipt, data: '{"remaining":0}' }],
    })

    await expect(snapshot.get('Edition', 'last')).resolves.toMatchObject({ remaining: 0 })
    // The transport's next answer reverts both the row and its pin to sequence 1.
    await expect(snapshot.get('Edition', 'last')).rejects.toThrow('incomplete_snapshot')
    expect(reads).toEqual([{ asOf: ['v1'] }])
  })

  test('keeps the original owner heads even if the caller edits the raw answer', async () => {
    const { provider, client } = fixture()
    const next = await provider.reserve('Edition', 'last', order)
    const snapshot = provider.snapshot()
    const answer = await snapshot.query({ kind: 'where', where: {} })
    answer.pins[0]!.heads[0] = next
    vi.spyOn(client, 'query').mockResolvedValueOnce({
      pins: [{ scope, commit: 'v1', heads: [next] }],
      rows: [],
    })
    await expect(snapshot.list('Edition')).rejects.toThrow('incomplete_snapshot')
    await expect(snapshot.list('Edition')).resolves.toMatchObject([{ remaining: 1 }])
  })

  test('allows owner heads in another order but rejects an omitted owner', async () => {
    const { provider, client } = fixture()
    const other = { ...initial, owner: 'two' }
    vi.spyOn(client, 'query')
      .mockResolvedValueOnce({ pins: [{ scope, commit: 'v1', heads: [initial, other] }], rows: [] })
      .mockResolvedValueOnce({ pins: [{ scope, commit: 'v1', heads: [other, initial] }], rows: [] })
    const snapshot = provider.snapshot()
    await expect(snapshot.list('Edition')).resolves.toEqual([])
    await expect(snapshot.list('Edition')).resolves.toEqual([])
    await expect(snapshot.list('Edition')).rejects.toThrow('incomplete_snapshot')
  })

  test('rejects an absent pin array before accepting a commit', async () => {
    const { provider, client } = fixture()
    const snapshot = provider.snapshot()
    // @ts-expect-error A malformed transport response can omit the pins.
    vi.spyOn(client, 'query').mockResolvedValueOnce({ rows: [initial] })
    await expect(snapshot.list('Edition')).rejects.toThrow('scope_mismatch')
    await expect(snapshot.list('Edition')).resolves.toMatchObject([{ remaining: 1 }])
  })

  test.each([{ remaining: 0 }, { remaining: '1' }, { remaining: true }, { missing: null }])(
    'rejects a document contradicting %o before pinning',
    async (where) => {
      const { provider, reads } = fixture([initial])
      const options = { atLeast: [initial] }
      const snapshot = provider.snapshot(options)
      await expect(snapshot.list('Edition', { where })).rejects.toThrow('unexpected_row')
      await expect(snapshot.list('Edition', { where: { remaining: 1 } })).resolves.toMatchObject([
        { remaining: 1 },
      ])
      expect(reads).toEqual([options, options])
    }
  )

  test('accepts matching typed scalar predicates including null', async () => {
    const where = { label: '1', remaining: 1, sold: false, owner: null }
    const row = { ...initial, data: JSON.stringify(where) }
    const snapshot = fixture([row]).provider.snapshot()
    await expect(snapshot.query({ kind: 'where', where })).resolves.toMatchObject({ rows: [row] })
  })

  test.each([
    { rows: [initial, initial], error: 'ambiguous_point' },
    { rows: [about], error: 'unexpected_row' },
    { rows: [{ ...initial, data: '' }], error: 'invalid_data' },
    { rows: [{ ...initial, data: '[]' }], error: 'invalid_data' },
    { rows: [{ ...initial, data: 'null' }], error: 'invalid_data' },
    { rows: [{ ...initial, data: '{"next":9007199254740992}' }], error: 'unsafe_number' },
  ])('rejects bad point result %# before pinning ($error)', async ({ rows, error }) => {
    const { provider, reads } = fixture(rows)
    const options = { atLeast: [initial] }
    const snapshot = provider.snapshot(options)
    await expect(snapshot.get('Edition', 'last')).rejects.toThrow(error)
    await expect(snapshot.get('Edition', 'last')).resolves.toMatchObject({ next: 40 })
    await snapshot.list('Edition')
    expect(reads).toEqual([options, options, { asOf: ['v1'] }])
  })

  test('an empty journal can pin a snapshot but cannot supply a row or write receipt', async () => {
    const { client, provider } = fixture()
    const genesis = { ...route, seq: '0', digest: ZERO }
    const pins = [{ scope, commit: 'empty', heads: [genesis] }]
    vi.spyOn(client, 'query')
      .mockResolvedValueOnce({ pins, rows: [{ ...initial, ...genesis }] })
      .mockResolvedValueOnce({ pins, rows: [] })
    const view = provider.snapshot()
    await expect(view.get('Edition', 'last')).rejects.toThrow('unexpected_row')
    expect(await view.get('Edition', 'last')).toBeNull()
    vi.spyOn(client, 'owner').mockReturnValue({
      get: async () => null,
      mutate: async ({ key, act, step }) => ({
        ...genesis,
        key,
        act,
        step,
        inputHash: ZERO,
        result: {},
      }),
    })
    await expect(provider.create('Edition', 'new', {})).rejects.toThrow('unexpected_receipt')
  })

  test('checks all verbs before loading any related targets or pinning their commit', async () => {
    const { provider, reads } = fixture([about, { ...about, verb: 'other' }])
    const options = { atLeast: [initial] }
    const snapshot = provider.snapshot(options)
    await expect(snapshot.related('Edition', 'last', 'about')).rejects.toThrow('unexpected_row')
    expect(reads).toEqual([options])
    await expect(snapshot.related('Edition', 'last', 'about')).resolves.toMatchObject([
      { next: 40 },
    ])
    expect(reads).toEqual([options, options, { asOf: ['v1'] }])
  })

  test('rejects invalid direct queries before calling the projection', async () => {
    const { provider, reads } = fixture()
    const snapshot = provider.snapshot()
    await expect(snapshot.query({ kind: 'point', id: '' })).rejects.toThrow('invalid_query')
    await expect(snapshot.query({ kind: 'outgoing', verb: '' })).rejects.toThrow('invalid_query')
    await expect(
      // @ts-expect-error Untyped clients can send nested predicates.
      snapshot.query({ kind: 'where', where: { next: { gt: 39 } } })
    ).rejects.toThrow('unsupported_predicate')
    await expect(snapshot.query({ kind: 'where', where: { next: Infinity } })).rejects.toThrow(
      'unsafe_number'
    )
    expect(reads).toEqual([])
  })

  test('validates raw document and edge results before returning them', async () => {
    const { provider } = fixture([initial])
    const snapshot = provider.snapshot()
    await expect(snapshot.query({ kind: 'outgoing' })).rejects.toThrow('unexpected_row')
    await expect(snapshot.query({ kind: 'incoming', verb: 'other' })).rejects.toThrow(
      'unexpected_row'
    )
    await expect(snapshot.query({ kind: 'incoming', target: 'order:8' })).rejects.toThrow(
      'unexpected_row'
    )
    await expect(snapshot.query({ kind: 'incoming', target: about.ref })).resolves.toMatchObject({
      rows: [about],
    })
    const malformed = fixture([initial, { ...initial, data: '{' }]).provider.snapshot()
    await expect(malformed.query({ kind: 'where', where: {} })).rejects.toThrow('invalid_data')
  })

  test('retains raw tombstones and permits untyped points across types', async () => {
    const rows = [initial, { ...initial, type: 'Book', deleted: 1 as const, data: '' }]
    const snapshot = fixture(rows).provider.snapshot()
    const answer = await snapshot.query({ kind: 'point', id: 'last', includeDeleted: true })
    expect(answer.rows).toEqual(rows)
  })

  test.each(['base', 'domain'] as const)(
    'allows incoming %s matches with different paths',
    async (match) => {
      const edge = { ...about, ref: 'https://example.org/books/2' }
      const snapshot = fixture([edge]).provider.snapshot()
      const answer = await snapshot.query({
        kind: 'incoming',
        target: 'https://example.org/books',
        match,
      })
      expect(answer.rows).toEqual([edge])
    }
  )

  test('wrong scope, unsafe numbers, stale proof and inconsistent pins fail closed', async () => {
    const { provider, setCurrent } = fixture()
    const { schema: _schema, h: _h, digest: _digest, ...fields } = initial
    setCurrent(sealVersion({ ...fields, tenant: 'hidden' }))
    await expect(provider.get('Edition', 'last')).rejects.toThrow('scope_mismatch')
    setCurrent(sealVersion({ ...fields, data: '{"wide":18446744073709551615}' }))
    await expect(provider.update('Edition', 'last', { next: 2 })).rejects.toThrow('unsafe_number')
    await expect(
      provider.snapshot({ atLeast: [{ ...initial, seq: '2' }] }).list('Edition')
    ).rejects.toThrow('incomplete_snapshot')
    await expect(provider.snapshot({ asOf: ['other'] }).list('Edition')).rejects.toThrow(
      'scope_mismatch'
    )
  })
})

describe('durable request isolation', () => {
  test('an echoed scope and receipt cannot change subsequent reads', async () => {
    const { provider, client } = fixture()
    const tenants: string[] = []
    vi.spyOn(client, 'query').mockImplementation(async ([requested], _query, options) => {
      tenants.push(requested!.tenant)
      return {
        pins: [{ scope: requested!, commit: 'v1', heads: options?.atLeast ?? [initial] }],
        rows: [],
      }
    })
    const snapshot = provider.snapshot({ atLeast: [initial] })
    const answer = await snapshot.query({ kind: 'where', where: {} })
    answer.pins[0]!.scope.tenant = 'other'
    answer.pins[0]!.heads[0]!.seq = '2'
    await expect(snapshot.list('Edition')).resolves.toEqual([])
    expect(tenants).toEqual(['shop', 'shop'])
  })

  test('owner reads and writes receive independent scopes', async () => {
    const { provider, client } = fixture()
    const owner = vi.spyOn(client, 'owner')
    await provider.get('Edition', 'last')
    owner.mock.calls[0]![0].tenant = 'other'
    await provider.reserve('Edition', 'last', order)
    owner.mock.calls[1]![0].tenant = 'other'
    await expect(provider.get('Edition', 'last')).resolves.toMatchObject({ $id: 'last' })
  })

  test('checks point results against the ID requested before awaiting a response', async () => {
    const { provider } = fixture()
    const request = { kind: 'point' as const, type: 'Edition', id: 'other' }
    const pending = provider.snapshot().query(request)
    request.id = 'last'
    await expect(pending).rejects.toThrow('unexpected_row')
  })

  test('captures predicates before waiting for a concurrent query to pin the commit', async () => {
    const { provider } = fixture()
    const snapshot = provider.snapshot()
    const first = snapshot.get('Edition', 'last')
    const where = { remaining: 0 }
    const pending = snapshot.list('Edition', { where })
    where.remaining = 1
    await first
    await expect(pending).rejects.toThrow('unexpected_row')
  })

  test('checks receipts against the submitted action and keeps the command independent', async () => {
    const { provider, client } = fixture()
    const input = {
      type: 'Edition',
      id: 'last',
      event: 'reserve',
      key: 'web-9',
      act: 'purchase-9',
      step: 1,
      reserve: { order: 'o:9' },
    }
    const mutate = vi.fn(async () => ({
      ...initial,
      key: 'web-9',
      act: 'other',
      step: 1,
      inputHash: ZERO,
      result: {},
    }))
    vi.spyOn(client, 'owner').mockReturnValue({ get: async () => null, mutate })
    const pending = provider.mutate(input)
    input.act = 'other'
    input.reserve.order = 'o:10'
    await expect(pending).rejects.toThrow('unexpected_receipt')
    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({ act: 'purchase-9', reserve: { order: 'o:9' } }),
      1
    )
  })

  test.each([
    { mismatch: 'another object', change: { obj: 'b'.repeat(64) } },
    { mismatch: 'another epoch', change: { epoch: 2 } },
    { mismatch: 'the same sequence', change: { seq: '0', digest: ZERO } },
    { mismatch: 'a skipped sequence', change: { seq: '2' } },
  ])('rejects $mismatch even when the client rewrites the expected head', async ({ change }) => {
    const { provider, client } = fixture()
    const expectedHead = { ...route, seq: initial.seq, digest: initial.digest }
    vi.spyOn(client, 'owner').mockReturnValue({
      get: async () => null,
      async mutate({ expectedHead: head, key, act, step }) {
        assert.isDefined(head)
        Object.assign(head, change)
        return {
          ...head,
          seq: (BigInt(head.seq) + 1n).toString(),
          digest: 'c'.repeat(64),
          key,
          act,
          step,
          inputHash: ZERO,
          result: {},
        }
      },
    })
    const edit = { type: 'Edition', id: 'last', event: 'edit', key: 'k', act: 'a', step: 0 }
    await expect(provider.mutate({ ...edit, expectedHead })).rejects.toThrow('unexpected_receipt')
    expect(expectedHead).toMatchObject({ ...route, seq: initial.seq, digest: initial.digest })
  })

  test('accepts a replay at the exact next owner sequence above the safe integer range', async () => {
    const { provider, client } = fixture()
    const action = { key: 'k', act: 'a', step: 0 }
    const expectedHead = { ...route, seq: '9007199254740992', digest: initial.digest }
    const receipt = {
      ...route,
      ...action,
      seq: '9007199254740993',
      digest: 'c'.repeat(64),
      inputHash: ZERO,
      result: {},
    }
    vi.spyOn(client, 'owner').mockReturnValue({
      get: async () => null,
      mutate: async () => receipt,
    })
    const edit = { type: 'Edition', id: 'last', event: 'edit', ...action, expectedHead }
    await expect(provider.mutate(edit)).resolves.toEqual(receipt)
    await expect(provider.mutate(edit)).resolves.toEqual(receipt)
  })

  test('captures search fields and pagination before the read starts', async () => {
    const { provider } = fixture()
    const snapshot = provider.snapshot()
    const options = { fields: ['$id'], limit: 1 }
    const search = snapshot.search('Edition', 'last', options)
    const list = snapshot.list('Edition', options)
    options.fields[0] = 'remaining'
    options.limit = 0
    await expect(search).resolves.toMatchObject([{ $id: 'last' }])
    await expect(list).resolves.toMatchObject([{ $id: 'last' }])
  })

  test('captures nested updates before reading the previous version', async () => {
    const { provider } = fixture()
    const patch = { details: { buyer: 'alice' } }
    const pending = provider.update('Edition', 'last', patch)
    patch.details.buyer = 'bob'
    await expect(pending).resolves.toMatchObject({ details: { buyer: 'alice' } })
  })
})

/** One journal that keeps the last version of each record and the links in force */
function journal() {
  const versions = new Map<string, Version>()
  const links = new Map<string, Set<string>>()
  let seq = 0
  let head = ZERO
  const client: DurableClient = {
    owner: () => ({
      async get(type, id) {
        return versions.get(`${type}/${id}`) ?? null
      },
      async mutate({ act, key, step, type, id, event, expected, data, rels = [], deleted = 0 }) {
        const name = `${type}/${id}`
        const prev = versions.get(name)
        if (expected !== (prev?.seq ?? '0')) throw Error('version_conflict')
        for (const rel of rels) {
          const link = `${name}.${rel.verb}`
          if (!links.has(link)) links.set(link, new Set())
          if (rel.deleted) links.get(link)!.delete(rel.ref)
          else links.get(link)!.add(rel.ref)
        }
        const version = sealVersion({
          ...route,
          ...{ actor: 'user', session: 's', source: 'test', act, step, type, id, event, rels },
          ...{ seq: String(++seq), ts: seq, prev: head, deleted, content: '' },
          data: data ?? prev?.data ?? '{}',
        })
        versions.set(name, version)
        head = version.digest
        return {
          ...route,
          ...{ seq: version.seq, digest: version.digest, act, key, step },
          ...{ inputHash: ZERO, result: {} },
        }
      },
    }),
    async query(_scopes, query) {
      const all = [...versions.values()]
      const heads = all.filter(({ digest }) => digest === head)
      return {
        pins: [{ scope, commit: 'v1', heads }],
        rows: all.filter(({ type, deleted }) => type === query.type && !deleted),
      }
    },
  }
  return { client, links }
}

test('sorts as every provider does', () => {
  const { client } = journal()
  const provider = createDurableProvider({ client, scope, route: () => 'one' })
  return sortsRecords(
    {
      create: (...record) => provider.create(...record),
      list: (...query) => provider.snapshot().list(...query),
    },
    // create() rejects it with unsafe_number
    { acceptsInfinity: false }
  )
})

describe('timestamps', () => {
  const open = () => {
    const { client } = journal()
    return { client, provider: createDurableProvider({ client, scope, route: () => 'one' }) }
  }

  test('records say when they were created and changed', async () => {
    const { provider } = open()
    const supplied = '2001-01-01T00:00:00.000Z'
    const before = Date.now()
    const created = await provider.create('Edition', 'a', { n: 1, createdAt: supplied })
    expect(Date.parse(created['createdAt'] as string)).toBeGreaterThanOrEqual(before)
    expect(created['updatedAt']).toBe(created['createdAt'])
    expect(await provider.get('Edition', 'a')).toEqual(created)

    await new Promise((resolve) => setTimeout(resolve, 3))
    const updated = await provider.update('Edition', 'a', { n: 2, createdAt: supplied })
    expect(updated).toMatchObject({ n: 2, createdAt: created['createdAt'] })
    expect(Date.parse(updated['updatedAt'] as string)).toBeGreaterThan(
      Date.parse(created['updatedAt'] as string)
    )
    expect(await provider.get('Edition', 'a')).toEqual(updated)
  })

  test('an update can add the creation time that an older record lacks', async () => {
    const { client, provider } = open()
    const action = { act: 'import', step: 0, key: 'import' }
    const old = { type: 'Edition', id: 'old', event: 'create', expected: '0', data: '{"n":1}' }
    await client.owner(scope, 'one').mutate({ ...old, ...action })
    expect(await provider.update('Edition', 'old', { n: 2 })).not.toHaveProperty('createdAt')
    const createdAt = '2001-01-01T00:00:00.000Z'
    await provider.update('Edition', 'old', { createdAt })
    expect(await provider.get('Edition', 'old')).toMatchObject({ n: 2, createdAt })
  })
})

let current: ReturnType<typeof journal>
createUndoSuite('DurableProvider', {
  factory() {
    current = journal()
    return createDurableProvider({ client: current.client, scope, route: () => 'one' })
  },
  relatesMissingRecords: false,
  // Only a snapshot can
  readsRelations: false,
  relatedIds: async (_provider, type, id, verb) =>
    [...(current.links.get(`${type}/${id}.${verb}`) ?? [])].map((ref) => ref.split(':').at(-1)),
})
