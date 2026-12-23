import { env, runInDurableObject } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { NSClient } from '../src/ns-client.js'
import type { NS } from '../src/ns-exports.js'
import type { ThingSearchOptions } from '../src/types.js'
import { searches } from './searching.suite.js'

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    NS: DurableObjectNamespace
  }
}

const open = () => env.NS.get(env.NS.newUniqueId())

describe('NS', () => {
  searches((work) => runInDurableObject(open(), (ns) => work(ns as unknown as NS)))

  it('reads no more rows than the same query with LIKE', () =>
    runInDurableObject(open(), async (object, state) => {
      const ns = object as unknown as NS
      for (let i = 0; i < 300; i++)
        await ns.create(i % 3 ? 'Other' : 'Text', {
          text: `${i % 2 ? '\u00c9' : 'e'} ${i % 5 ? 'match' : 'none'}`,
          n: -i,
        })
      const { sql } = state.storage
      const cursors: SqlStorageCursor<Record<string, SqlStorageValue>>[] = []
      const exec = ((query: string, ...params: unknown[]) => {
        const cursor = sql.exec(query, ...params)
        cursors.push(cursor)
        return cursor
      }) as SqlStorage['exec']
      Object.assign(ns, { sql: { exec } })
      const read = async (work: () => Promise<unknown>) => {
        cursors.length = 0
        await work()
        return cursors.reduce((total, { rowsRead }) => total + rowsRead, 0)
      }
      const like = (rest: string) => {
        const cursor = sql.exec(`SELECT * FROM things WHERE LOWER(data) LIKE '%match%' ${rest}`)
        cursor.toArray()
        return cursor.rowsRead
      }

      const queries: [ThingSearchOptions, string][] = [
        [{ limit: 5 }, 'ORDER BY rowid LIMIT 5'],
        [{ limit: 5, offset: 20 }, 'ORDER BY rowid LIMIT 5 OFFSET 20'],
        [{ noun: 'Text', limit: 5 }, "AND noun = 'Text' ORDER BY rowid LIMIT 5"],
        [{ orderBy: 'n', limit: 5 }, "ORDER BY json_extract(data, '$.n'), rowid LIMIT 5"],
        [{}, 'ORDER BY rowid LIMIT 100'],
        [{ limit: 1000 }, 'ORDER BY rowid LIMIT 1000'],
      ]
      for (const [options, rest] of queries) {
        const rows = await read(() => ns.search('match', options))
        expect(rows).toBeGreaterThan(0)
        expect(rows, rest).toBeLessThanOrEqual(like(rest))
      }
      const rows = await read(() => ns.exportPage('things', 0, { query: 'match' }))
      expect(rows).toBeLessThanOrEqual(like('AND rowid > 0 ORDER BY rowid LIMIT 1000'))
    }))
})

describe('NSClient', () =>
  searches(
    (work) => {
      const stub = open()
      const fetch = ((url: string, init?: RequestInit) => stub.fetch(url, init)) as typeof fetch
      return work(new NSClient({ baseUrl: 'https://ns.test', fetch }))
    },
    { url: true }
  ))
