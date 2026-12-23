/** The HTTP route to NS, on real Durable Objects. */
import { env, SELF } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import worker, { fetchNamespace, type Env } from '../src/ns-exports.js'
import { createDBProviderAdapter } from '../src/ai-database-adapter.js'
import { NSClient } from '../src/ns-client.js'
import { sessions } from './owner.fixture.js'

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    NS: DurableObjectNamespace
  }
}

const base = 'https://ns.test'
const names = () => {
  const run = crypto.randomUUID()
  return { mine: `mine-${run}`, theirs: `theirs-${run}` }
}

/** Reach an object as the previous version did: by the plain namespace, with no check. */
const stored = (namespace: string) =>
  new NSClient({
    baseUrl: base,
    fetch: ((url: string, init?: RequestInit) =>
      env.NS.get(env.NS.idFromName(namespace)).fetch(url, init)) as typeof fetch,
  })

const configured = (namespace?: string): Env => ({
  NS: env.NS,
  ...(namespace !== undefined && { NS_NAMESPACE: namespace }),
})

async function refused(response: Response, status: number, error: string) {
  const body = (await response.json()) as { error: string; message: string }
  expect([response.status, body.error]).toEqual([status, error])
  return body.message
}

const json = (body: unknown) => JSON.stringify(body)
const routes: [method: string, path: string, body?: string][] = [
  ['POST', '/nouns', json({ name: 'Post' })],
  ['GET', '/nouns'],
  ['GET', '/nouns/Post'],
  ['POST', '/verbs', json({ name: 'write' })],
  ['GET', '/verbs'],
  ['GET', '/verbs/write'],
  ['POST', '/things', json({ noun: 'Post', id: 'new', data: { title: 'New' } })],
  ['GET', '/things?noun=Post'],
  ['GET', '/things/one'],
  ['PATCH', '/things/one', json({ data: { title: 'Changed' } })],
  ['PUT', '/things/one', json({ noun: 'Post', data: { title: 'Replaced' } })],
  ['GET', '/search?q=Secret'],
  ['POST', '/actions', json({ verb: 'write', subject: 'one', object: 'two' })],
  ['GET', '/actions'],
  ['GET', '/actions/missing'],
  ['DELETE', '/actions/missing'],
  ['GET', '/edges/one'],
  ['GET', '/related/one'],
  ['GET', '/export/things'],
  ['GET', '/export/actions'],
  ['POST', '/batch/things', json({ noun: 'Post', items: [{ title: 'Batch' }] })],
  ['PATCH', '/batch/things', json({ updates: [{ id: 'one', data: { title: 'Changed' } }] })],
  ['DELETE', '/batch/things', json({ ids: ['one'] })],
  ['POST', '/batch/actions', json({ actions: [{ verb: 'write' }] })],
  ['DELETE', '/things/one'],
  // Not routes. They must be refused in the same way, before the object sees them.
  ['PUT', '/nouns/Post', json({ name: 'Post' })],
  ['OPTIONS', '/things'],
  ['HEAD', '/things/one'],
  ['GET', '/'],
]
const send = ([method, path, body]: (typeof routes)[number], ns?: string) => {
  const url = new URL(path, base)
  if (ns !== undefined) url.searchParams.set('ns', ns)
  return new Request(url, { method, ...(body !== undefined && { body }) })
}

afterEach(() => sessions.clear())

describe('default handler', () => {
  it('serves only the configured namespace, on every method and route', async () => {
    const { mine, theirs } = names()
    await stored(theirs).create('Post', { title: 'Secret' }, 'one')
    for (const route of routes)
      await refused(
        await worker.fetch(send(route, theirs), configured(mine)),
        403,
        'NAMESPACE_DENIED'
      )
    // Nothing was read, changed or remapped to the caller's own object
    expect(await stored(theirs).list('Post')).toMatchObject([
      { id: 'one', data: { title: 'Secret' } },
    ])
    expect(await stored(theirs).listNouns()).toEqual([])
    expect(await stored(theirs).listActions()).toEqual([])
    expect(await stored(mine).list('Post')).toEqual([])
    expect(await stored(mine).listNouns()).toEqual([])
  })

  it('answers every route as the object does, with and without the matching parameter', async () => {
    for (const named of [true, false]) {
      const { mine, theirs: twin } = names()
      for (const ns of [mine, twin]) await stored(ns).create('Post', { title: 'Secret' }, 'one')
      const direct = env.NS.get(env.NS.idFromName(twin))
      for (const route of routes) {
        const response = await worker.fetch(send(route, named ? mine : undefined), configured(mine))
        const expected = await direct.fetch(send(route))
        expect([...route, response.status]).toEqual([...route, expected.status])
        await Promise.all([response.arrayBuffer(), expected.arrayBuffer()])
      }
      // The routes changed the granted object: 'one' was deleted and 'new' was created
      expect(await stored(mine).get('one')).toBeNull()
      expect(await stored(mine).get('new')).toMatchObject({ data: { title: 'New' } })
    }
  })

  it('refuses every route when no usable namespace is configured', async () => {
    const idFromName = vi.fn()
    const NS = { idFromName, get: vi.fn() } as unknown as DurableObjectNamespace
    for (const route of routes)
      for (const ns of [undefined, 'default', 'undefined'])
        expect(
          await refused(
            await worker.fetch(send(route, ns), { NS }),
            500,
            'NAMESPACE_NOT_CONFIGURED'
          )
        ).toContain('NS_NAMESPACE')
    for (const namespace of ['', 'a.b', 'a/b', ' shop', 'a'.repeat(65), null, 7, ['shop'], {}])
      await refused(
        await worker.fetch(new Request(base + '/nouns'), { NS, NS_NAMESPACE: namespace as string }),
        500,
        'NAMESPACE_NOT_CONFIGURED'
      )
    expect(idFromName).not.toHaveBeenCalled()
  })

  it('refuses malformed, near and repeated names without naming the real one', async () => {
    const { mine, theirs } = names()
    const ask = (query: string) =>
      worker.fetch(new Request(`${base}/nouns?${query}`), configured(mine))
    for (const ns of [
      '',
      '.',
      'a.b',
      '../' + mine,
      'a b',
      mine + '\n',
      mine + '\0',
      'ñ',
      'a'.repeat(65),
    ])
      await refused(await ask('ns=' + encodeURIComponent(ns)), 400, 'INVALID_NAMESPACE')
    for (const query of [
      'ns=' + mine.toUpperCase(),
      `ns=${mine}&ns=${theirs}`,
      `ns=${theirs}&ns=${mine}`,
      `n%73=${theirs}`,
    ])
      expect(await refused(await ask(query), 403, 'NAMESPACE_DENIED')).not.toContain(mine)
    expect((await ask(`ns=${mine}&ns=${mine}`)).status).toBe(200)
  })

  it('keeps data stored before the upgrade readable under its existing name', async () => {
    // 'default' is where callers that sent no parameter were stored
    for (const namespace of ['default', names().mine]) {
      const { id } = await stored(namespace).create('Post', { title: 'Before' })
      const response = await worker.fetch(
        new Request(`${base}/things/${id}`),
        configured(namespace)
      )
      expect(await response.json()).toMatchObject({ id, data: { title: 'Before' } })
    }
  })
})

describe('fetchNamespace', () => {
  it('checks current access on every request and accepts only true', async () => {
    const { mine } = names()
    const authorize = vi.fn<() => Promise<boolean>>().mockResolvedValue(false)
    const grant = { namespace: mine, authorize }
    for (const route of routes)
      await refused(await fetchNamespace(send(route, mine), env, grant), 403, 'NAMESPACE_DENIED')
    expect(authorize).toHaveBeenCalledTimes(routes.length)
    for (const answer of [undefined, 1, 'yes']) {
      authorize.mockResolvedValueOnce(answer as never)
      await refused(await fetchNamespace(send(routes[1]!), env, grant), 403, 'NAMESPACE_DENIED')
    }
    expect(await stored(mine).listNouns()).toEqual([])
    authorize.mockResolvedValueOnce(true)
    expect((await fetchNamespace(send(routes[1]!), env, grant)).status).toBe(200)
  })

  it('stays closed, and says nothing internal, when the check fails or the grant is unusable', async () => {
    const { mine } = names()
    const authorize = () => Promise.reject(new Error('directory at 10.0.0.1 offline'))
    const message = await refused(
      await fetchNamespace(send(routes[1]!), env, { namespace: mine, authorize }),
      500,
      'INTERNAL_ERROR'
    )
    expect(message).not.toContain('10.0.0.1')
    await refused(
      await fetchNamespace(send(routes[1]!), env, { namespace: mine, authorize: true as never }),
      500,
      'INTERNAL_ERROR'
    )
    await refused(
      await fetchNamespace(send(routes[1]!), env, undefined as never),
      500,
      'NAMESPACE_NOT_CONFIGURED'
    )
  })
})

describe('the ai-database adapter over NS', () => {
  it('relates and unrelates more than one page', async () => {
    const client = stored(names().mine)
    const adapter = createDBProviderAdapter(client)
    const parts = await client.createMany(
      'Part',
      Array.from({ length: 1_000 }, (_, n) => ({ n }))
    )
    parts.push(...(await client.createMany('Part', [{ n: 1_000 }, { n: 1_001 }])))
    const link = ({ id }: { id: string }) => ({ verb: 'has', subject: 'hub', object: id })
    await client.performMany(parts.slice(0, 1_000).map(link))
    await client.performMany(parts.slice(1_000).map(link))
    // Several edges to one thing count once
    await client.performMany(Array.from({ length: 1_000 }, () => link(parts[0]!)))
    const related = async () => (await adapter.related('Hub', 'hub', 'has')).length
    expect(await adapter.list('Part')).toHaveLength(1_002)
    expect(await related()).toBe(1_002)
    await adapter.unrelate('Hub', 'hub', 'has', 'Part', parts[0]!.id)
    expect(await related()).toBe(1_001)
  })
})

describe('an orderBy that is no field name', () => {
  it('is a mistake of the caller, not of the server', async () => {
    const stub = env.NS.get(env.NS.newUniqueId())
    for (const path of ['things?noun=Item', 'search?q=a']) {
      const response = await stub.fetch(
        `https://ns.test/${path}&orderBy=${encodeURIComponent("a') --")}`
      )
      expect(response.status, path).toBe(400)
      expect(await response.text()).toContain('orderBy')
    }
  })
})

describe('the verb of edges() and related()', () => {
  it('applies in every direction', async () => {
    const client = stored(names().mine)
    for (const id of ['a', 'b', 'c', 'd']) await client.create('Item', {}, id)
    for (const verb of ['like', 'hide']) {
      await client.perform(verb, 'a', verb === 'like' ? 'b' : 'c')
      await client.perform(verb, verb === 'like' ? 'c' : 'd', 'a')
    }
    for (const [direction, ids] of [
      ['out', ['b']],
      ['in', ['c']],
      ['both', ['b', 'c']],
    ] as const) {
      const edges = await client.edges('a', 'like', direction)
      expect(edges.map(({ verb }) => verb)).toEqual(ids.map(() => 'like'))
      const things = await client.related('a', 'like', direction)
      expect(things.map(({ id }) => id).sort()).toEqual(ids)
    }
    expect(await client.edges('a', undefined, 'both')).toHaveLength(4)
  })
})

describe('where in search()', () => {
  it('is applied before the limit, with the types of its values', async () => {
    const client = stored(names().mine)
    const base = { text: 'needle 100%', draft: false, size: 5, note: null }
    await client.createMany('Item', [
      { ...base, draft: true, size: '5', note: 'a' },
      { ...base },
      { ...base, text: 'other' },
      { text: 'needle', size: 6 },
    ])
    const search = async (where: Record<string, unknown>) =>
      (await client.search('needle', { where, limit: 1 })).map(({ data }) => data)
    for (const where of [{ draft: false }, { size: 5 }, { note: null }, { draft: false, size: 5 }])
      expect(await search(where), JSON.stringify(where)).toEqual([base])
    expect(await search({ note: undefined })).toEqual([{ text: 'needle', size: 6 }])
    expect(await search({ size: { over: 4 } })).toEqual([])
    expect(await client.search('needle', { where: {} })).toHaveLength(3)
    await expect(search({ "a') OR 1=1 --": 1 })).rejects.toThrow('where')
  })

  it('comes with noun, order and offset, all before the limit', async () => {
    const { mine } = names()
    const client = stored(mine)
    await client.createMany('Other', [{ name: 'match b' }])
    await client.createMany('Item', [{ name: 'match c' }, { name: 'match a' }, { name: 'match b' }])
    const search = async (options: object) =>
      (await client.search<{ name: string }>('match', options)).map(({ data }) => data.name)
    expect(await search({ noun: 'Item', limit: 1 })).toEqual(['match c'])
    expect(await search({ noun: 'Item', orderBy: 'name', limit: 1, offset: 1 })).toEqual([
      'match b',
    ])
    expect(await search({ orderBy: 'name', order: 'desc', limit: 1 })).toEqual(['match c'])
    // The client refuses these, and so does the object, as other callers can reach it
    const object = env.NS.get(env.NS.idFromName(mine))
    for (const [field, value] of [
      ['orderBy', "a') --"],
      ['limit', '2.5'],
      ['limit', '10abc'],
      ['offset', 'NaN'],
    ] as const) {
      const given = field === 'orderBy' ? value : Number(value)
      await expect(search({ [field]: given })).rejects.toThrow(`Invalid ${field}`)
      const params = new URLSearchParams({ q: 'match', [field]: value })
      const response = await object.fetch(`${base}/search?${params}`)
      expect(await refused(response, 400, 'VALIDATION_ERROR')).toContain(`Invalid ${field}`)
    }
  })

  it('filters what an NS from before it returns', async () => {
    const things = [
      { noun: 'Item', data: { draft: true } },
      { noun: 'Item', data: { draft: false } },
      { noun: 'Other', data: { draft: false } },
    ]
    const client = new NSClient({ baseUrl: base, fetch: async () => Response.json(things) })
    const where = { draft: false }
    expect(await client.search('needle', { noun: 'Item', where })).toEqual([things[1]])
  })
})

describe('the limit of related() and edges()', () => {
  it('reaches the object, above and below the default of 100', async () => {
    const client = stored(names().mine)
    const things = await client.createMany(
      'Item',
      Array.from({ length: 150 }, (_, index) => ({ index }))
    )
    await client.performMany(things.map(({ id }) => ({ verb: 'link', subject: 'hub', object: id })))
    const counts = async (limit?: number) => {
      const options = limit === undefined ? undefined : { limit }
      return [
        (await client.related('hub', 'link', 'out', options)).length,
        (await client.edges('hub', 'link', 'out', options)).length,
      ]
    }
    expect(await counts()).toEqual([100, 100])
    expect(await counts(500)).toEqual([150, 150])
    expect(await counts(20)).toEqual([20, 20])

    const pages = [0, 100].map((offset) => ({ limit: 100, offset }))
    for (const read of ['related', 'edges'] as const) {
      const read100 = (page: object) => client[read]('hub', 'link', 'both', page)
      const ids = (await Promise.all(pages.map(read100))).flat().map(({ id }) => id)
      expect([ids.length, new Set(ids).size]).toEqual([150, 150])
    }
  })
})

describe('NSClient through an authenticating host', () => {
  const connect = (token: string, namespace?: string) =>
    new NSClient({
      baseUrl: base,
      ...(namespace !== undefined && { namespace }),
      fetch: ((url: string, init?: RequestInit) =>
        SELF.fetch(url, {
          ...init,
          headers: {
            ...(init?.headers as Record<string, string>),
            authorization: `Bearer ${token}`,
          },
        })) as typeof fetch,
    })

  it('reaches its own namespace, with or without naming it', async () => {
    const { mine, theirs } = names()
    sessions.set('ann', { namespace: mine, active: true })
    sessions.set('bob', { namespace: theirs, active: true })
    const ann = connect('ann')
    await ann.defineNoun({ name: 'Post' })
    const post = await ann.create('Post', { title: 'Hello' })
    await ann.update(post.id, { title: 'Changed' })
    await ann.perform('publish', post.id)
    expect(await connect('ann', mine).get(post.id)).toMatchObject({ data: { title: 'Changed' } })
    expect(await ann.listActions({ subject: post.id })).toHaveLength(1)
    expect(await connect('bob').get(post.id)).toBeNull()
    expect(await connect('bob').list('Post')).toEqual([])
    expect(await stored(mine).get(post.id)).toMatchObject({ data: { title: 'Changed' } })
    expect(await ann.delete(post.id)).toBe(true)
  })

  it('reports a refusal instead of returning an empty result', async () => {
    const { mine, theirs } = names()
    sessions.set('ann', { namespace: mine, active: true })
    await stored(theirs).create('Post', { title: 'Secret' }, 'one')
    const denied = { statusCode: 403, message: expect.stringContaining('403') }
    const thief = connect('ann', theirs)
    await expect(thief.get('one')).rejects.toMatchObject(denied)
    await expect(thief.list('Post')).rejects.toMatchObject(denied)
    await expect(thief.delete('one')).rejects.toMatchObject(denied)
    await expect(connect('nobody', mine).listNouns()).rejects.toMatchObject(denied)
    expect(await stored(theirs).get('one')).not.toBeNull()
  })

  it('stops an open client when its access is revoked', async () => {
    const { mine } = names()
    const session = { namespace: mine, active: true }
    sessions.set('ann', session)
    const ann = connect('ann')
    await ann.create('Post', { title: 'Hello' }, 'one')
    session.active = false
    await expect(ann.get('one')).rejects.toMatchObject({ statusCode: 403 })
    await expect(ann.update('one', { title: 'Late' })).rejects.toMatchObject({ statusCode: 403 })
    session.active = true
    expect(await ann.get('one')).toMatchObject({ data: { title: 'Hello' } })
  })
})
