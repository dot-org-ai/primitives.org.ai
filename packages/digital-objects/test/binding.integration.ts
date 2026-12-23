/** One module-level definition for several SQLite Durable Objects of one isolate. */
import { env, runInDurableObject } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { DO, type DOContext, type DOStorage } from '../src/do.js'
import type { EffectWriter } from './owner.fixture.js'
import { keepsStoragesApart, type InObject } from './binding.suite.js'

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    NS: DurableObjectNamespace
    EFFECTS: DurableObjectNamespace<EffectWriter>
  }
}

const wait = async (isTrue: () => boolean) => {
  while (!isTrue()) await new Promise((resolve) => setTimeout(resolve, 2))
}

/** The records of an object, which are read and written at once */
const direct = ({ kv }: DurableObjectStorage): DOStorage => ({
  get: <T>(key: string) => kv.get<T>(key) ?? null,
  put: (key, value) => kv.put(key, value),
  delete: (key) => kv.delete(key),
  list: (options) => new Map(kv.list(options)),
})

/** Reads from a copy in memory. Workers cannot see when another object uses that. */
function cached({ kv }: DurableObjectStorage): DOStorage {
  const records = new Map(kv.list())
  return {
    get: <T>(key: string) => (records.get(key) as T) ?? null,
    put(key, value) {
      records.set(key, value)
      // As an adapter that writes later, in the object that it belongs to
      void Promise.resolve().then(() => kv.put(key, value))
    },
    delete: (key) => records.delete(key) && kv.delete(key),
    list: () => new Map(records),
  }
}

for (const [name, adapt] of Object.entries({ direct, cached })) {
  describe(`Durable Objects with ${name} access`, () => {
    keepsStoragesApart((): InObject => {
      const stubs = new Map<string, DurableObjectStub>()
      return (object, work) => {
        const stub = stubs.get(object) ?? env.NS.get(env.NS.newUniqueId())
        stubs.set(object, stub)
        return runInDurableObject(stub, async (_, { storage }) => await work(adapt(storage)))
      }
    }, wait)
  })
}

it('repeats only the migration that failed after the object restarts', async () => {
  const ran: number[] = []
  let broken = true
  const Note = DO({
    $type: 'Note',
    $version: 4,
    'migrate.2': async () => void ran.push(2),
    'migrate.3': async ($: DOContext) => {
      ran.push(3)
      $.create(`written-by-run-${ran.length}`, {})
      await new Promise((resolve) => setTimeout(resolve, 2))
      if (broken) throw new Error('disk full')
    },
    'migrate.4': async () => void ran.push(4),
  })
  const id = env.EFFECTS.newUniqueId()
  const start = <R>(use: (notes: typeof Note, instance: unknown) => Promise<R>) =>
    runInDurableObject(env.EFFECTS.get(id), async (instance, { storage }) => {
      const result = await use(Note.bind(direct(storage)), instance)
      await storage.sync()
      return result
    })

  const failed = await start(async (notes, instance) => {
    await expect(notes.ready()).rejects.toThrow('disk full')
    return instance
  })
  expect(ran).toEqual([2, 3])
  await expect(env.EFFECTS.get(id).restart()).rejects.toThrow('restarted')

  broken = false
  await start(async (notes, instance) => {
    expect(instance).not.toBe(failed)
    await notes.ready()
    // What the failed run wrote is still there
    expect(notes.instances().map(({ $id }) => $id)).toEqual([
      'written-by-run-2',
      'written-by-run-3',
    ])
    // The definition itself still works, because it is the same object
    expect(Note.instances()).toHaveLength(2)
  })
  expect(ran).toEqual([2, 3, 3, 4])
})
