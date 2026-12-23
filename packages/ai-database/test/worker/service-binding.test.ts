/** Calls DatabaseService through a service binding, so every call crosses real Workers RPC. */
import { createExecutionContext, SELF } from 'cloudflare:test'
import { describe, expect, it, vi } from 'vitest'
import { runMigrations } from '../../src/schema/migration.js'
import { DatabaseService, type DatabaseServiceCore } from '../../src/worker.js'
import { createWorkerProvider } from '../../src/worker/db-provider.js'

// SELF is a service binding to this package's Worker. RPC makes every method async.
const binding = SELF as unknown as Pick<DatabaseService, 'open'>

describe('DatabaseService over a service binding', () => {
  it('open() returns the service', async () => {
    const service = (await binding.open()) as DatabaseServiceCore
    const post = await service.create('Post', { title: 'Hello' })
    expect(await service.get('Post', post.$id)).toMatchObject({ title: 'Hello' })
  })

  it('createWorkerProvider() reads a record with its id and type, and can remove a field', async () => {
    const provider = createWorkerProvider(await binding.open())
    await provider.create('Memo', 'a', { title: 'Hello', old: 1 })
    expect(await provider.get('Memo', 'a')).toMatchObject({ $id: 'a', $type: 'Memo', old: 1 })
    expect(await provider.get('Memo', 'a')).toEqual((await provider.list('Memo'))[0])
    expect(await provider.get('Memo', 'none')).toBeNull()

    const up = [{ type: 'removeField' as const, entityName: 'Memo', fieldName: 'old' }]
    await runMigrations(provider, [{ version: 1, description: 'Remove old', up, down: [] }])
    expect(await provider.get('Memo', 'a')).not.toHaveProperty('old')
  })

  it('accepts calls on open() before it resolves', async () => {
    const post = await binding.open().create('Post', { title: 'Named' })
    expect(await binding.open('bound').get('Post', post.$id)).toMatchObject({ title: 'Named' })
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

  it('refuses to open until a namespace is configured', () => {
    // The type stub for WorkerEntrypoint declares no constructor arguments
    const Service = DatabaseService as unknown as new (ctx: object, env: object) => DatabaseService
    const worker = new Service(createExecutionContext(), {})
    for (const namespace of [undefined, 'default', 'bound']) {
      expect(() => worker.open(namespace)).toThrow('Set DATABASE_NAMESPACE')
      expect(() => worker.connect(namespace)).toThrow('Set DATABASE_NAMESPACE')
    }
  })

  it('reports a refused subscription through createWorkerProvider', async () => {
    const errors: unknown[][] = []
    const provider = createWorkerProvider(binding.open('other'), {
      onError: (error, method) => void errors.push([(error as Error).message, method]),
    })
    provider.on('Post.*', () => {})()
    await vi.waitFor(() =>
      expect(errors).toEqual([[expect.stringContaining('namespace is denied'), 'on']])
    )
  })

  it('delivers events, and handler failures, through createWorkerProvider', async () => {
    const heard: string[] = []
    const provider = createWorkerProvider((await binding.open()) as DatabaseServiceCore)
    const stop = provider.on('Rpc.seen', async ({ event }) => {
      heard.push(event)
      throw new Error('handler failed')
    })
    await scheduler.wait(20)
    await expect(provider.emit('Rpc.seen', {})).rejects.toThrow('handler failed')
    expect(heard).toEqual(['Rpc.seen'])
    stop()
    await scheduler.wait(20)
    await provider.emit('Rpc.seen', {})
    expect(heard).toEqual(['Rpc.seen'])
  })
})
