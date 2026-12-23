/** Calls DigitalObjectsWorker through a service binding, so every call crosses real Workers RPC. */
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { createDBProviderAdapter } from '../src/ai-database-adapter.js'
import { createSnapshot, exportJSONL, importJSONL } from '../src/r2-persistence.js'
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

  it('reads the nouns and verbs that are defined', async () => {
    const service = (await binding.open()) as DigitalObjectsService
    await service.defineNoun({ name: 'Invoice' })
    await service.defineVerb({ name: 'approve' })
    expect(await service.getNoun('Invoice')).toMatchObject({ plural: 'invoices' })
    expect(await service.getVerb('approve')).toMatchObject({ event: 'approved' })
    expect(await service.getNoun('Missing')).toBeNull()
    expect(await service.getVerb('miss')).toBeNull()
    expect(await service.listNouns()).toContainEqual(expect.objectContaining({ name: 'Invoice' }))
    expect(await service.listVerbs()).toContainEqual(expect.objectContaining({ name: 'approve' }))
  })

  it('serves the ai-database adapter', async () => {
    const service = (await binding.open()) as unknown as DigitalObjectsProvider
    const database = createDBProviderAdapter(service)
    await database.create('Author', 'ann', { name: 'Ann' })
    await database.create('Book', 'one', { title: 'One' })
    await database.relate('Author', 'ann', 'wrote', 'Book', 'one')
    expect(await database.related('Author', 'ann', 'wrote')).toMatchObject([{ $id: 'one' }])
    await database.unrelate('Author', 'ann', 'wrote', 'Book', 'one')
    expect(await database.related('Author', 'ann', 'wrote')).toEqual([])
  })

  it('applies where to a search', async () => {
    const service = (await binding.open()) as DigitalObjectsService
    await service.create('Searched', { text: 'needle', draft: true })
    await service.create('Searched', { text: 'needle', draft: false })
    const found = await service.search('needle', { where: { draft: false }, limit: 1 })
    expect(found).toMatchObject([{ data: { draft: false } }])
  })

  it('exports and stores what it holds', async () => {
    const service = (await binding.open()) as unknown as DigitalObjectsProvider
    await service.defineNoun({ name: 'Export' })
    await service.create('Export', { title: 'Kept' }, 'exported')
    expect(await exportJSONL(service)).toContain('"exported"')
    const stored: string[] = []
    const bucket = {
      put: async (_key: string, body: string) => void stored.push(body),
      list: async () => ({ objects: [] }),
    }
    await createSnapshot(service, bucket as never, 'bound')
    expect(stored.join()).toContain('"exported"')
  })

  it('refuses to store a thing with an empty id', async () => {
    const service = (await binding.open()) as DigitalObjectsService
    await expect((async () => service.create('Unnamed', {}, ''))()).rejects.toThrow('id')
    await expect((async () => service.put('Unnamed', {}, ''))()).rejects.toThrow('id')
    expect(await service.list('Unnamed')).toEqual([])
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
