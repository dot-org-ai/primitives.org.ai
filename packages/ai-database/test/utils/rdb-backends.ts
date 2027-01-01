import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { RDBProviderAdapter } from '../../src/rdb-provider-adapter.js'
import { InMemoryRDB } from './in-memory-rdb.js'

type RDB = ConstructorParameters<typeof RDBProviderAdapter>[0]

export interface RDBBackend {
  name: string
  create: () => RDB
}

/** The part of `node:sqlite` used here. The installed @types/node does not know the module. */
interface SqliteModule {
  DatabaseSync: new (path: string) => {
    prepare(query: string): {
      all(...params: (string | number | null)[]): Record<string, unknown>[]
    }
  }
}

export const rdbBackends: RDBBackend[] = [{ name: 'in memory', create: () => new InMemoryRDB() }]

// The real RDB is a separate repository. Its tables live in Node's own SQLite here.
const source = process.env['RDB_SRC'] ?? resolve(__dirname, '../../../../../rdb/src')
if (existsSync(resolve(source, 'rdb.ts'))) {
  const { RDB } = (await import(/* @vite-ignore */ resolve(source, 'rdb.ts'))) as {
    RDB: new (sql: unknown) => RDB
  }
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as unknown as SqliteModule

  rdbBackends.push({
    name: 'rdb repository',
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
