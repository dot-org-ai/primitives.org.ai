/** What importing over a thing that exists must do, on every provider. */
import { expect, it } from 'vitest'
import { importJSONL, replayWAL } from '../src/r2-persistence.js'
import type { DigitalObjectsProvider } from '../src/types.js'

type Run = (work: (things: DigitalObjectsProvider) => Promise<void>) => Promise<void>

const line = (data: unknown) => JSON.stringify({ type: 'thing', data })

/**
 * `open` gives a new provider that refuses to store data that contains 'poison'.
 * `atomic` is false for a provider that can only put the old thing back, as a new one.
 */
export function replacesSafely(open: () => Promise<Run> | Run, atomic = true) {
  it('replaces all of a thing', async () => {
    await (
      await open()
    )(async (things) => {
      const first = await things.create('Post', { title: 'old', draft: true }, 'one')
      await things.perform('like', 'user', 'one')
      await importJSONL(things, line({ id: 'one', noun: 'Page', data: { title: 'new' } }))

      const stored = await things.get('one')
      expect(stored).toMatchObject({ id: 'one', noun: 'Page' })
      expect(stored?.data).toEqual({ title: 'new' })
      // Another creation time, so that undo of the first create() leaves the new thing alone
      expect(+new Date(stored!.createdAt)).toBeGreaterThan(+new Date(first.createdAt))
      expect(await things.list('Post')).toEqual([])
      expect(await things.listActions({ object: 'one' })).toHaveLength(1)
    })
  })

  it('creates a thing that does not exist', async () => {
    await (
      await open()
    )(async (things) => {
      await importJSONL(things, line({ id: 'one', noun: 'Post', data: { title: 'new' } }))
      expect((await things.get('one'))?.data).toEqual({ title: 'new' })
    })
  })

  it.each([
    ['no noun', { id: 'one', data: { title: 'new' } }],
    ['an empty noun', { id: 'one', noun: '', data: { title: 'new' } }],
    ['no data', { id: 'one', noun: 'Post' }],
    ['data that the store refuses', { id: 'one', noun: 'Post', data: { title: 'poison' } }],
  ])('keeps the thing when the new one has %s', async (_, bad) => {
    await (
      await open()
    )(async (things) => {
      await things.create('Post', { title: 'old' }, 'one')
      const { noun, data, ...times } = (await things.get('one'))!
      const before = expect.objectContaining({ noun, data, ...(atomic && times) })
      await expect(importJSONL(things, line(bad))).rejects.toThrow()
      expect(await things.get('one')).toEqual(before)

      const bucket = {
        list: async () => ({ objects: [{ key: 'wal/shop/1.json' }] }),
        get: async () => ({ json: async () => ({ ...bad, type: 'create', timestamp: 1 }) }),
      }
      await expect(replayWAL(things, bucket as never, 'shop')).rejects.toThrow()
      expect(await things.get('one')).toEqual(before)
    })
  })

  it('refuses an empty id, which no route could address', async () => {
    await (
      await open()
    )(async (things) => {
      const data = { title: 'lost' }
      await expect(things.create('Post', data, '')).rejects.toThrow(/\bid\b/)
      if (things.put) await expect(things.put('Post', data, '')).rejects.toThrow(/\bid\b/)
      await expect(importJSONL(things, line({ id: '', noun: 'Post', data }))).rejects.toThrow(
        /\bid\b/
      )
      expect(await things.list('Post')).toEqual([])
    })
  })
}
