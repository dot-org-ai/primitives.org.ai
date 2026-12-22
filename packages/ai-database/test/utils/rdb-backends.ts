import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { RDBProviderAdapter } from '../../src/rdb-provider-adapter.js'
import { InMemoryRDB } from './in-memory-rdb.js'

type RDB = ConstructorParameters<typeof RDBProviderAdapter>[0]

export interface RDBBackend {
  name: string
  /** Whether `$regex` filters work, which the adapter's search() depends on */
  regex: boolean
  create: () => RDB
}

export const rdbBackends: RDBBackend[] = [
  { name: 'in memory', regex: true, create: () => new InMemoryRDB() },
]

// The real RDB is a separate repository. Its tables live in Node's own SQLite here.
const source = process.env['RDB_SRC'] ?? resolve(__dirname, '../../../../../rdb/src')
if (existsSync(resolve(source, 'rdb.ts'))) {
  const { RDB } = (await import(/* @vite-ignore */ resolve(source, 'rdb.ts'))) as {
    RDB: new (sql: unknown) => RDB
  }
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')

  rdbBackends.push({
    name: 'rdb repository',
    regex: false,
    create: () => {
      const database = new DatabaseSync(':memory:')
      return new RDB({
        exec(query: string, ...params: (string | number | null)[]) {
          const rows = database.prepare(query).all(...params)
          return { toArray: () => rows }
        },
      })
    },
  })
}
