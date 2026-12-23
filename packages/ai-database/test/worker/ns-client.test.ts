/** Providers over a real NSClient, which sends JSON to the Durable Object of digital-objects */
import { env } from 'cloudflare:test'
import { createDBProviderAdapter, NSClient } from 'digital-objects'
import { describe, expect, it } from 'vitest'
import { runMigrations } from '../../src/schema/migration.js'
import { hydrateEntity } from '../../src/schema/resolve.js'
import { parseSchema } from '../../src/schema/parse.js'
import type { DBProvider } from '../../src/schema/provider.js'
import { linksEqualText } from '../exact-references.js'

function open() {
  const stub = env.NS!.get(env.NS!.idFromName(crypto.randomUUID()))
  const requests: string[] = []
  const client = new NSClient({
    baseUrl: 'https://ns.test',
    fetch: ((url: string, init?: RequestInit) => {
      requests.push(new URL(url).pathname)
      return stub.fetch(url, init)
    }) as typeof fetch,
  })
  return { provider: createDBProviderAdapter(client) as DBProvider, client, requests }
}

describe.skipIf(!env.NS)('over NSClient', () => {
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

  it('links equal text only', () => linksEqualText(open().provider))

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
