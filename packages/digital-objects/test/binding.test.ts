/** The same as binding.integration.ts, with storages in plain memory, where nothing else keeps two apart. */
import { describe, expect, it, vi } from 'vitest'
import { DO, type DOContext, type DOStorage } from '../src/index.js'
import { keepsStoragesApart, type InObject } from './binding.suite.js'

function memory(data = new Map<string, unknown>()): DOStorage & { data: Map<string, unknown> } {
  return {
    data,
    get: <T>(key: string) => (data.get(key) as T) ?? null,
    put: (key, value) => void data.set(key, value),
    delete: (key) => data.delete(key),
    list: () => new Map(data),
  }
}

describe('storages in memory', () => {
  keepsStoragesApart(
    (): InObject => {
      const objects = new Map<string, Map<string, unknown>>()
      return async (name, work) => {
        const data = objects.get(name) ?? new Map<string, unknown>()
        objects.set(name, data)
        return await work(memory(data))
      }
    },
    (isTrue) => vi.waitFor(() => expect(isTrue()).toBe(true), { interval: 1, timeout: 10_000 })
  )
})

describe('bind()', () => {
  it('keeps what bind() returned with its storage when that is bound again', () => {
    const [a, b] = [memory(), memory()]
    const first = DO({ $type: 'Note' }).bind(a)
    const second = first.bind(b)
    first.create('a1', {})
    second.create('b1', {})
    expect(a.data.has('a1') && !a.data.has('b1')).toBe(true)
    expect(b.data.has('b1') && !b.data.has('a1')).toBe(true)
  })

  it('counts the storage of DO(definition, storage) as the first', () => {
    const [a, b] = [memory(), memory()]
    const Note = DO({ $type: 'Note' }, a)
    Note.create('a1', {})
    Note.bind(a)
    expect(Note.get('a1')).not.toBeNull()
    Note.bind(b)
    expect(() => Note.get('a1')).toThrow('more than one storage')
  })

  it('goes on after a restart in which a migration failed', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const data = new Map<string, unknown>()
    let broken = true
    const Note = DO({
      $type: 'Note',
      $version: 2,
      'migrate.2': () => {
        if (broken) throw new Error('disk full')
      },
    })
    expect(() => Note.bind(memory(data))).toThrow('disk full')
    broken = false
    Note.bind(memory(data))
    Note.create('a1', {})
    expect(data.has('a1')).toBe(true)
    vi.restoreAllMocks()
  })

  it('refuses the definition itself after a failed first bind(), also if it had records in memory', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const Note = DO({
      $type: 'Note',
      $version: 2,
      'migrate.2': () => {
        throw new Error('disk full')
      },
    })
    Note.create('m1', {})
    expect(() => Note.bind(memory())).toThrow('disk full')
    expect(() => Note.create('m2', {})).toThrow('did not finish')
    vi.restoreAllMocks()
  })

  it('returns a definition that can be extended, like the one it came from', () => {
    const storage = memory()
    const bound = DO({ $type: 'Note', title: 'Title' }).bind(storage)
    const Memo = bound({ $type: 'Memo', due: 'Date' })
    expect(Object.keys(Memo.fields)).toEqual(['title', 'due'])
    expect(Memo.$extends).toBe('Note')
    // The extension has no storage until it is bound itself
    Memo.create('m1', {})
    expect(storage.data.has('m1')).toBe(false)
    expect(bound.bind(memory())({ $type: 'Again' }).$type).toBe('Again')
  })

  it('leaves records in memory where they are, also for a handler that goes on after it', async () => {
    let go = () => {}
    const Note = DO({
      $type: 'Note',
      onNoteCreated: async ({ $id }: { $id: string }, $: DOContext) => {
        if ($id !== 'm1') return
        await new Promise<void>((resolve) => (go = resolve))
        $.create('m2', {})
      },
    })
    Note.create('m1', {})
    const storage = memory()
    Note.bind(storage)
    go()
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect([...storage.data.keys()].filter((key) => !key.startsWith('$'))).toEqual([])
  })
})
