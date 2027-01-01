import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDBProviderAdapter } from '../src/ai-database-adapter.js'
import { ascendingDates, CreationTimes } from '../src/creation-times.js'
import { ConflictError } from '../src/errors.js'
import { createMemoryProvider } from '../src/memory-provider.js'
import { importJSONL, exportJSONL } from '../src/r2-persistence.js'

describe('creation times', () => {
  beforeEach(() => void vi.useFakeTimers({ now: 1_000 }))
  afterEach(() => void vi.useRealTimers())

  it('moves on only for a key that was deleted in the same millisecond', () => {
    const times = new CreationTimes()
    times.deleted('a', times.next('a'))
    expect(times.next('a')).toBe(1_001)
    expect(times.next('b')).toBe(1_000)

    times.deleted('a', 1_001)
    expect(times.next('a')).toBe(1_002)
    vi.setSystemTime(1_005)
    expect(times.next('a')).toBe(1_005)
  })

  it('lets undo tell the record of another caller apart in the same millisecond', async () => {
    const things = createMemoryProvider()
    const [ours, theirs] = [createDBProviderAdapter(things), createDBProviderAdapter(things)]
    const created = await ours.create('Post', 'one', { by: 'us' })
    await theirs.delete('Post', 'one')
    await theirs.create('Post', 'one', { by: 'them' })

    await ours.undoCreate!('Post', 'one', created)
    expect(await ours.get('Post', 'one')).toMatchObject({ by: 'them' })
  })
})

describe('the memory provider and duplicate ids', () => {
  it('rejects an id that exists, whatever its noun, and keeps the thing', async () => {
    const things = createMemoryProvider()
    await things.create('Post', { title: 'first' }, 'one')
    for (const noun of ['Post', 'Page']) {
      await expect(things.create(noun, {}, 'one')).rejects.toThrow(ConflictError)
    }
    expect((await things.get('one'))?.data).toEqual({ title: 'first' })
  })

  it('lets one of two adapters create an id', async () => {
    const things = createMemoryProvider()
    const results = await Promise.allSettled(
      [1, 2].map((by) => createDBProviderAdapter(things).create('Post', 'one', { by }))
    )
    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected'])
  })

  it('still imports over things that exist', async () => {
    const things = createMemoryProvider()
    await things.defineNoun({ name: 'Post' })
    await things.create('Post', { title: 'saved' }, 'one')
    const saved = await exportJSONL(things)
    await things.update('one', { title: 'changed' })
    await importJSONL(things, saved)
    expect((await things.get('one'))?.data).toEqual({ title: 'saved' })
  })
})

describe('ascendingDates', () => {
  it('gives each call a later date, and follows the clock once it has caught up', () => {
    vi.useFakeTimers({ now: 1000 })
    try {
      const next = ascendingDates()
      expect([next(), next(), next()].map(Number)).toEqual([1000, 1001, 1002])
      vi.setSystemTime(5000)
      expect(Number(next())).toBe(5000)
    } finally {
      vi.useRealTimers()
    }
  })
})
