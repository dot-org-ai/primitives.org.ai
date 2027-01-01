/**
 * Type declarations for optional @mdxdb/* packages
 *
 * These modules are optional dependencies that may or may not be installed.
 * `resolveProvider()` imports them dynamically for the DATABASE_URL forms they
 * serve and fails closed (throws) when the form is explicit and the package is
 * missing — see ./schema/database-url.ts.
 */

declare module '@mdxdb/fs' {
  import type { DatabaseProvider } from './types.js'
  export function createFsProvider(options: { root: string }): DatabaseProvider
}

declare module '@mdxdb/clickhouse' {
  import type { DatabaseProvider } from './types.js'
  export function createClickhouseProvider(options: {
    /** ClickHouse HTTP(S) URL, e.g. http://localhost:8123 */
    url: string
  }): Promise<DatabaseProvider>
}
