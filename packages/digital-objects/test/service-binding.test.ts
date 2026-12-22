/** Calls DigitalObjectsWorker through a service binding, so every call crosses real Workers RPC. */
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { importJSONL } from '../src/r2-persistence.js'
import type { DigitalObjectsProvider } from '../src/types.js'
import type { DigitalObjectsWorker, DigitalObjectsService } from '../src/worker.js'

// SELF is a service binding to this package's Worker. RPC makes every method async.
const binding = SELF as unknown as Pick<DigitalObjectsWorker, 'open'>

describe('DigitalObjectsWorker over a service binding', () => {
  it('open() returns the service', async () => {
    const service = (await binding.open()) as DigitalObjectsService
    const post = await service.create('Post', { title: 'Hello' })
    expect(await service.get(post.id)).toMatchObject({ data: { title: 'Hello' } })
  })

  it('accepts calls on open() before it resolves', async () => {
    const post = await binding.open().create('Post', { title: 'Named' })
    expect(await binding.open('bound').get(post.id)).toMatchObject({ data: { title: 'Named' } })
  })

  it('imports things with new and existing ids', async () => {
    const service = (await binding.open()) as unknown as DigitalObjectsProvider
    for (const title of ['new', 'replaced']) {
      const data = { id: 'imported', noun: 'Import', data: { title } }
      await importJSONL(service, JSON.stringify({ type: 'thing', data }))
      expect((await service.get('imported'))?.data).toEqual({ title })
    }
    expect(await service.list('Import')).toHaveLength(1)
  })

  it('refuses a namespace other than the configured one', async () => {
    for (const namespace of ['other', 'default', 'Bound'])
      await expect((async () => binding.open(namespace).list('Post'))()).rejects.toThrow(
        'Access to this namespace is denied'
      )
    for (const namespace of ['', 'a/b', 'bound '])
      await expect((async () => binding.open(namespace).list('Post'))()).rejects.toThrow(
        'Invalid namespace ID'
      )
  })
})
