/** Calls DatabaseService through a service binding, so every call crosses real Workers RPC. */
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { DatabaseService, DatabaseServiceCore } from '../../src/worker.js'

// SELF is a service binding to this package's Worker. RPC makes every method async.
const binding = SELF as unknown as Pick<DatabaseService, 'open'>

describe('DatabaseService over a service binding', () => {
  it('open() returns the service', async () => {
    const service = (await binding.open()) as DatabaseServiceCore
    const post = await service.create('Post', { title: 'Hello' })
    expect(await service.get('Post', post.$id)).toMatchObject({ title: 'Hello' })
  })

  it('accepts calls on open() before it resolves', async () => {
    const post = await binding.open('bound').create('Post', { title: 'Named' })
    expect(await binding.open('bound').get('Post', post.$id)).toMatchObject({ title: 'Named' })
    expect(await binding.open('other').get('Post', post.$id)).toBeNull()
  })
})
