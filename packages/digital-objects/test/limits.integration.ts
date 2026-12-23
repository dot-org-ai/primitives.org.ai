/** Input that meets a limit of SQLite in a Durable Object */
import { env, runInDurableObject } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { NSClient } from '../src/ns-client.js'
import type { NS } from '../src/ns-exports.js'
import type { ActionStatusType, DigitalObjectsProvider } from '../src/types.js'

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    NS: DurableObjectNamespace
  }
}

const open = () => env.NS.get(env.NS.newUniqueId())
const LONG_NAME = 'x'.repeat(60_000)
/** More than a row can hold in local development. Cloudflare documents 8 MB. */
const LARGE = { text: 'x'.repeat(9_000_000) }

function nested(levels: number): unknown {
  let value: unknown = 1
  for (let i = 0; i < levels; i++) value = [value]
  return value
}

function limits(
  run: (work: (provider: DigitalObjectsProvider) => Promise<void>) => Promise<void>,
  { url = false } = {}
) {
  it('filters by many fields', () =>
    run(async (provider) => {
      const values = [1, 'text', true, null, undefined]
      const fields = (count: number) =>
        Object.fromEntries(Array.from({ length: count }, (_, i) => [`f${i}`, values[i % 5]]))
      const all = fields(300)
      await provider.create('Wide', all, 'match')
      for (const [i, wrong] of [2, 'other', false, 0, 'here'].entries())
        await provider.create('Wide', { ...all, [`f${295 + i}`]: wrong }, `wrong-${i}`)
      await provider.create('Wide', all, 'second')
      const ids = (things: { id: string }[]) => things.map(({ id }) => id)
      for (const where of [fields(60), fields(120)])
        expect(await provider.list('Wide', { where, limit: 1000 })).toHaveLength(7)
      expect(ids(await provider.list('Wide', { where: all }))).toEqual(['match', 'second'])
      expect(ids(await provider.list('Wide', { where: all, offset: 1 }))).toEqual(['second'])
      expect(ids(await provider.list('Wide', { where: all, limit: 1 }))).toEqual(['match'])
      expect(ids(await provider.search('text', { where: all }))).toEqual(['match', 'second'])
      expect(ids(await provider.find('Wide', all))).toEqual(['match', 'second'])
      const filter = { noun: 'Wide', where: all }
      const page = await provider.exportPage('things', undefined, filter)
      expect(ids(page.items)).toEqual(['match', 'second'])
    }))

  it('filters and sorts by a field with a long name', () =>
    run(async (provider) => {
      // A URL has less room
      const name = url ? LONG_NAME.slice(0, 10_000) : LONG_NAME
      for (const n of [2, 1, 3]) await provider.create('Long', { [name]: n, n })
      const numbers = async (options: object) =>
        (await provider.list<{ n: number }>('Long', options)).map(({ data }) => data.n)
      expect(await numbers({ where: { [name]: 1 } })).toEqual([1])
      expect(await numbers({ orderBy: name })).toEqual([1, 2, 3])
      expect(await numbers({ orderBy: name, order: 'desc', limit: 2 })).toEqual([3, 2])
    }))

  it('takes a list of statuses with repeats', () =>
    run(async (provider) => {
      await provider.perform('note', 'a')
      const status = Array<ActionStatusType>(120).fill('completed')
      expect(await provider.listActions({ status })).toHaveLength(1)
    }))

  it('refuses data that is too large for a row, and stores nothing', () =>
    run(async (provider) => {
      await provider.create('Text', { text: 'small' }, 'kept')
      for (const write of [
        () => provider.create('Text', LARGE),
        () => provider.put('Text', LARGE, 'kept'),
        () => provider.update('kept', LARGE),
        () => provider.createMany('Text', [{ text: 'fits' }, LARGE]),
        () => provider.updateMany([{ id: 'kept', data: LARGE }]),
        () => provider.perform('note', 'a', 'b', LARGE),
        () => provider.performMany([{ verb: 'note' }, { verb: 'note', data: LARGE }]),
        () => provider.defineNoun({ name: 'Text', description: LARGE.text }),
        () => provider.defineVerb({ name: 'note', description: LARGE.text }),
      ])
        await expect(write()).rejects.toMatchObject({
          statusCode: 400,
          message: expect.stringContaining('too large'),
        })
      expect((await provider.list('Text')).map(({ data }) => data)).toEqual([{ text: 'small' }])
      expect(await provider.listActions()).toEqual([])
      expect(await provider.getNoun('Text')).toBeNull()
    }))

  it('refuses data that is nested too deeply for a filter', () =>
    run(async (provider) => {
      await provider.create('Tree', { n: 1, tree: nested(900) }, 'fits')
      const data = { n: 1, tree: nested(1100) }
      for (const write of [
        () => provider.create('Tree', data),
        () => provider.put('Tree', data, 'fits'),
        () => provider.update('fits', data),
        () => provider.createMany('Tree', [data]),
        () => provider.updateMany([{ id: 'fits', data }]),
      ])
        await expect(write()).rejects.toMatchObject({
          statusCode: 400,
          message: expect.stringContaining('nested too deeply'),
        })
      const options = { where: { n: 1 }, orderBy: 'n' }
      expect(await provider.list('Tree', options)).toHaveLength(1)
    }))
}

describe('NS', () =>
  limits((work) => runInDurableObject(open(), (ns) => work(ns as unknown as NS))))

describe('NSClient', () =>
  limits(
    (work) => {
      const stub = open()
      const fetch = ((url: string, init?: RequestInit) => stub.fetch(url, init)) as typeof fetch
      return work(new NSClient({ baseUrl: 'https://ns.test', fetch }))
    },
    { url: true }
  ))
