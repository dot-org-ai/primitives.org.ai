/** Providers over a real NSClient, which sends JSON to the Durable Object of digital-objects */
import { env } from 'cloudflare:test'
import { createDBProviderAdapter, NSClient } from 'digital-objects'
import { describe, expect, it } from 'vitest'
import { runMigrations } from '../../src/schema/migration.js'
import type { DBProvider } from '../../src/schema/provider.js'

function open() {
  const stub = env.NS!.get(env.NS!.idFromName(crypto.randomUUID()))
  const client = new NSClient({
    baseUrl: 'https://ns.test',
    fetch: ((url: string, init?: RequestInit) => stub.fetch(url, init)) as typeof fetch,
  })
  return { provider: createDBProviderAdapter(client) as DBProvider }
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
})
