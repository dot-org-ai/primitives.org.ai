/** Providers over a real NSClient, which sends JSON to the Durable Object of digital-objects */
import { env } from 'cloudflare:test'
import { createDBProviderAdapter, NSClient } from 'digital-objects'
import { describe, expect, it } from 'vitest'
import { runMigrations } from '../../src/schema/migration.js'
import { hydrateEntity } from '../../src/schema/resolve.js'
import { parseSchema } from '../../src/schema/parse.js'
import type { DBProvider } from '../../src/schema/provider.js'
import { recordWrites } from '../../src/schema/recorded-writes.js'
import { linksEqualText } from '../exact-references.js'
import { followsIds } from '../follows-ids.suite.js'
import { createUndoSuite } from '../undo-suite.js'

/** With `old`, the NS ignores the names of removed fields, like one of an earlier version */
function open(ns = { old: false }) {
  const stub = env.NS!.get(env.NS!.idFromName(crypto.randomUUID()))
  const requests: string[] = []
  const client = new NSClient({
    baseUrl: 'https://ns.test',
    fetch: ((url: string, init?: RequestInit) => {
      requests.push(new URL(url).pathname)
      if (!ns.old || typeof init?.body !== 'string') return stub.fetch(url, init)
      const drop = (key: string, value: unknown) => (key === 'remove' ? undefined : value)
      return stub.fetch(url, { ...init, body: JSON.stringify(JSON.parse(init.body), drop) })
    }) as typeof fetch,
  })
  return { provider: createDBProviderAdapter(client) as DBProvider, client, requests }
}

describe.skipIf(!env.NS)('over NSClient', () => {
  for (const old of [false, true]) {
    createUndoSuite(`NSClient with ${old ? 'an old' : 'a current'} NS`, {
      factory: () => open({ old }).provider,
      // related() filters by the type of the target here
      relatedIds: async (provider, _type, id, verb, toType) =>
        (await provider.related(toType, id, verb)).map((row) => row['$id']),
    })
  }

  it.each(followsIds.filter(([name]) => name.includes('create')))(
    '%s',
    (_name, check) => check(async () => open().provider),
    60_000
  )

  it('undo names a record of which an old NS stored a part of an update', async () => {
    const { provider, client } = open({ old: true })
    await provider.create('Skill', 'sql', { name: 'SQL', level: 1, extra: 'x' })
    const { provider: recorded, undo } = recordWrites(provider)
    const update = recorded.update('Skill', 'sql', { level: 3, extra: undefined })
    await expect(update).rejects.toThrow('Update the NS Worker')
    expect((await undo(new Error('stop'))).message).toBe(
      'stop. Could not undo: the previous values of Skill/sql'
    )
    expect((await client.get('sql'))!.data).toEqual({ name: 'SQL', level: 3, extra: 'x' })
  })

  it('a migration leaves no value in a field that it removes or renames', async () => {
    const { provider } = open()
    await provider.create('User', 'ann', { ssn: 'secret', userName: 'ann', keep: 1 })
    const result = await runMigrations(provider, [
      {
        version: 1,
        description: 'Clean up',
        up: [
          { type: 'removeField', entityName: 'User', fieldName: 'ssn' },
          {
            type: 'renameField',
            entityName: 'User',
            oldFieldName: 'userName',
            newFieldName: 'name',
          },
        ],
        down: [],
      },
    ])
    expect(result).toMatchObject({ toVersion: 1, errors: [] })
    const user = await provider.get('User', 'ann')
    expect(user).toMatchObject({ name: 'ann', keep: 1 })
    expect(user!['ssn'] ?? null).toBeNull()
    expect(user!['userName'] ?? null).toBeNull()
  })

  it('links equal text only', () => linksEqualText(open().provider), 60_000)

  it('a migration that an earlier NS stopped finishes after the update of the NS', async () => {
    const ns = { old: true }
    const { provider, client } = open(ns)
    await provider.create('User', 'ann', { ssn: 'secret', userName: 'ann', keep: 1 })
    await provider.create('User', 'bo', { ssn: 'hidden', userName: null, keep: 2 })
    const rename = { oldFieldName: 'userName', newFieldName: 'name' }
    const migrations = [
      { type: 'removeField' as const, entityName: 'User', fieldName: 'ssn' },
      { type: 'renameField' as const, entityName: 'User', ...rename },
    ].map((step, i) => ({ version: i + 1, description: step.type, up: [step], down: [] }))

    for (const version of [1, 2]) {
      ns.old = true
      for (const _ of ['first', 'again']) {
        const stopped = await runMigrations(provider, migrations, version)
        expect(stopped).toMatchObject({ toVersion: version - 1, migrationsRun: false })
        expect(stopped.errors[0]!.error.message).toContain('Update the NS Worker')
      }
      ns.old = false
      const done = await runMigrations(provider, migrations, version)
      expect(done).toMatchObject({ toVersion: version, errors: [] })
    }
    const fields = async (id: string) => (await client.get(id))!.data
    expect(await fields('ann')).toEqual({ name: 'ann', keep: 1 })
    expect(await fields('bo')).toEqual({ name: null, keep: 2 })
  })

  it.each([true, false])('undo empties a field that an NS cannot remove (old: %s)', async (old) => {
    const { provider, client } = open({ old })
    await provider.create('User', 'ann', { name: 'Ann' })
    const { provider: recorded, undo } = recordWrites(provider)
    await recorded.update('User', 'ann', { name: 'Bo', ssn: 'secret' })
    const { message } = await undo(new Error('disk full'))
    const { data } = (await client.get('ann'))!
    expect(data).toEqual(old ? { name: 'Ann', ssn: null } : { name: 'Ann' })
    const report = '. Could not undo: the previous values of User/ann'
    expect(message).toBe(`disk full${old ? report : ''}`)
  })

  it('reads a list back reference in one pass', async () => {
    const { provider, client, requests } = open()
    for (const page of [0, 1]) {
      const posts = Array.from({ length: 800 }, (_, i) => ({
        title: `${page}-${i}`,
        tags: i % 400 ? [] : ['news'],
      }))
      await client.createMany('Post', posts)
    }
    const schema = parseSchema({
      Post: { title: 'string', tags: ['Tag.posts'] },
      Tag: { a: 'string' },
    })
    const tag = hydrateEntity(
      { $id: 'news' },
      schema.entities.get('Tag')!,
      schema,
      async () => provider
    )
    requests.length = 0
    expect(await tag['posts']).toHaveLength(4)
    expect(requests).toEqual(['/related/news', '/export/things', '/export/things'])
  })
})
