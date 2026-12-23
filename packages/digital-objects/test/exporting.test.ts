import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { MemoryProvider } from '../src/memory-provider.js'
import {
  compactWAL,
  exportJSONL,
  exportLines,
  importJSONL,
  replayWAL,
} from '../src/r2-persistence.js'
import type { DigitalObjectsProvider } from '../src/types.js'
import type { DigitalObjectsWorker } from '../src/worker.js'
import { exportsEverything } from './exporting.suite.js'

const binding = SELF as unknown as Pick<DigitalObjectsWorker, 'open'>

/** A provider from before exportPage() */
const withoutPages = (): DigitalObjectsProvider =>
  Object.assign(new MemoryProvider(), { exportPage: undefined })

describe('the memory provider', () => exportsEverything(() => (work) => work(new MemoryProvider())))

describe('the service, over Workers RPC', () =>
  exportsEverything(
    () => async (work) => {
      await work((await binding.open()) as unknown as DigitalObjectsProvider)
    },
    // The service has no find()
    { find: false }
  ))

describe('a provider without exportPage()', () => {
  it('is exported in full', async () => {
    const source = withoutPages()
    await source.defineNoun({ name: 'Post' })
    for (let n = 0; n < 1_250; n++) {
      await source.create('Post', { n }, `${n}`)
      await source.perform('like', `${n}`)
    }
    const target = new MemoryProvider()
    expect(await importJSONL(target, await exportJSONL(source))).toMatchObject({
      things: 1_250,
      actions: 1_250,
    })
  })

  it('is exported in full when its pages are smaller than asked for', async () => {
    const source = withoutPages()
    await source.defineNoun({ name: 'Post' })
    for (let n = 0; n < 250; n++) {
      await source.create('Post', { n }, `${n}`)
      await source.perform('like', `${n}`)
    }
    const [list, listActions] = [source.list.bind(source), source.listActions.bind(source)]
    const cap = <T extends { limit?: number }>(options?: T) => ({ ...options, limit: 30 })
    source.list = (noun, options) => list(noun, cap(options))
    source.listActions = (options) => listActions(cap(options))
    expect(await importJSONL(new MemoryProvider(), await exportJSONL(source))).toMatchObject({
      things: 250,
      actions: 250,
    })
  })

  it('refuses one that gives a single record per page, unless there is only one', async () => {
    for (const total of [0, 1, 2, 5]) {
      const source = withoutPages()
      await source.defineNoun({ name: 'Post' })
      for (let n = 0; n < total; n++) await source.create('Post', { n }, `${n}`)
      const list = source.list.bind(source)
      source.list = (noun, options) => list(noun, { ...options, limit: 1 })
      const lines = (async () => {
        const all: string[] = []
        for await (const line of exportLines(source)) all.push(line)
        return all
      })()
      if (total > 1) await expect(lines).rejects.toThrow('one record')
      else expect(await lines).toHaveLength(total + 1)
    }
  })

  it('stops the export when records move between pages, because it could miss some', async () => {
    const source = withoutPages()
    await source.defineNoun({ name: 'Post' })
    for (let n = 0; n < 250; n++) await source.create('Post', { n }, `${n}`)
    const lines = exportLines(source)
    await expect(
      (async () => {
        for await (const line of lines) if (line.includes('"id":"0"')) await source.delete('0')
      })()
    ).rejects.toThrow('changed')
  })
})

describe('pages of large things', () => {
  it('stay well below the 32 MiB that one RPC call can carry', async () => {
    const source = new MemoryProvider()
    for (let n = 0; n < 40; n++) await source.create('Post', 'x'.repeat(1_000_000))
    const first = await source.exportPage('things')
    expect(JSON.stringify(first.items).length).toBeLessThan(8_000_000)
    let total = first.items.length
    for (let next = first.next; next !== undefined; ) {
      const page = await source.exportPage('things', next)
      total += page.items.length
      next = page.next
    }
    expect(total).toBe(40)
  })
})

describe('a WAL of more than one R2 page', () => {
  it('is replayed and compacted in full', async () => {
    const keys = Array.from({ length: 2_500 }, (_, n) => `wal/shop/${1_000_000 + n}.json`)
    const objects = new Set(keys)
    const snapshot = JSON.stringify({ timestamp: 1, wal: '1002498_0', namespace: 'shop' })
    // R2 lists and deletes at most 1,000 objects in one call
    const bucket = {
      list: async ({ cursor }: { cursor?: string }) => {
        const rest = [...objects].filter((key) => !cursor || key > cursor)
        const page = rest.slice(0, 1_000).map((key) => ({ key }))
        const truncated = rest.length > 1_000
        return { objects: page, truncated, ...(truncated && { cursor: page.at(-1)!.key }) }
      },
      get: async (key: string) => ({
        json: async () => ({ type: 'create', noun: 'Post', id: key, data: {}, timestamp: 1 }),
        text: async () => (key.includes('latest') ? snapshot : '{}'),
      }),
      put: async (key: string) => void objects.add(key),
      delete: async (batch: string[]) => {
        if (batch.length > 1_000) throw new Error('Too many keys')
        for (const key of batch) objects.delete(key)
      },
    }
    const target = new MemoryProvider()
    expect(await replayWAL(target, bucket as never, 'shop')).toBe(2_500)
    expect(await target.get(keys.at(-1)!)).not.toBeNull()
    expect(await compactWAL(bucket as never, 'shop')).toBe(2_499)
    expect([...objects]).toEqual([keys.at(-1)])
  })
})
