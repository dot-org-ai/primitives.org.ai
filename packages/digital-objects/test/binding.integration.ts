/** One module-level definition for several SQLite Durable Objects of one isolate. */
import { env, runInDurableObject } from 'cloudflare:test'
import { describe, expect, it, vi } from 'vitest'
import { DO, type DOContext, type DOStorage } from '../src/do.js'
import type { EffectWriter, NoteObject } from './owner.fixture.js'
import { keepsStoragesApart, type InObject } from './binding.suite.js'

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    NS: DurableObjectNamespace
    NOTES: DurableObjectNamespace<NoteObject>
    EFFECTS: DurableObjectNamespace<EffectWriter>
  }
}

// The test pool waits forever for a log of an object that was aborted before the log was sent
vi.spyOn(console, 'log').mockImplementation(() => {})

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

describe('a definition that a constructor binds', () => {
  const newNotes = () => {
    const id = env.NOTES.newUniqueId()
    // A new stub for each call, because that of an object that broke stays broken
    return () => env.NOTES.get(id)
  }
  /** Sets up the module. It has started before, so it is not bound to the new definition. */
  const newDefinition = async () => {
    const control = newNotes()
    await control().newDefinition()
    return control
  }

  it('goes on when a migration failed in the first start of the only object', async () => {
    const control = await newDefinition()
    const a = newNotes()
    await control().failNext()
    await expect(a().add('a1')).rejects.toThrow('disk full')

    // Not in memory in silence, while no storage is bound
    await expect(control().addShared('lost')).rejects.toThrow('did not finish')

    expect(await a().add('a1')).toEqual(['a1'])
    expect(await a().addShared('a2')).toEqual(['a1', 'a2'])
  })

  it('stays with the first object when a second fails to start, until that starts', async () => {
    const control = await newDefinition()
    const [a, b] = [newNotes(), newNotes()]
    await a().add('a1')
    await control().failNext()
    await expect(b().add('b1')).rejects.toThrow('disk full')
    expect(await a().addShared('a2')).toEqual(['a1', 'a2'])

    expect(await b().add('b1')).toEqual(['b1'])
    await expect(a().addShared('a3')).rejects.toThrow('more than one storage')
    expect(await a().add('a3')).toEqual(['a1', 'a2', 'a3'])
  })

  it('goes on when the only object restarts, but not after deleteAll()', async () => {
    await newDefinition()
    const a = newNotes()
    await a().add('a1')
    await expect(a().restart()).rejects.toThrow('restarted')
    expect(await a().addShared('a2')).toEqual(['a1', 'a2'])

    await a().wipe()
    await expect(a().restart()).rejects.toThrow('restarted')
    await expect(a().addShared('a3')).rejects.toThrow('more than one storage')
    expect(await a().add('a3')).toEqual(['a3'])
  })
})
