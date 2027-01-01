/**
 * DATABASE_URL parsing — pure, synchronous, adapter-free.
 *
 * Only forms that a shipped adapter can serve are accepted:
 *
 * | DATABASE_URL                     | Provider   | Backed by                              |
 * | -------------------------------- | ---------- | -------------------------------------- |
 * | unset / `./content` (any path)   | fs         | `@mdxdb/fs` (git-friendly .mdx files)  |
 * | `file:./content`, `file://…`     | fs         | `@mdxdb/fs`                            |
 * | `clickhouse://host:8123/db`      | clickhouse | `@mdxdb/clickhouse` (HTTP)             |
 * | `clickhouses://host:8443/db`     | clickhouse | `@mdxdb/clickhouse` (HTTPS)            |
 * | `:memory:` / `memory://`         | memory     | built-in `MemoryProvider`              |
 *
 * Everything else FAILS CLOSED with {@link UnsupportedDatabaseUrlError}. In
 * particular the forms that used to be documented but never had an adapter —
 * `sqlite://<path>`, `libsql://` / `*.turso.io` (Turso) and `chdb://<path>`
 * (embedded ClickHouse) — are rejected at parse time. A silent fallback to the
 * in-memory provider would run a misconfigured production database against
 * memory and lose every write; an error at startup is the only safe answer.
 *
 * Cloudflare-native storage (`do://<name>`, and `sqlite://<name>` as its alias)
 * is resolved by the `mdxdb` package, which registers its provider through
 * `setProvider()` before any entity operation runs. Those schemes are named in
 * the error so the fix is one line away.
 *
 * @packageDocumentation
 */

/** Default filesystem root when DATABASE_URL is unset. */
export const DEFAULT_FS_ROOT = './content'

/** Providers ai-database can resolve on its own from DATABASE_URL. */
export type DatabaseUrlProvider = 'fs' | 'clickhouse' | 'memory'

/** Parsed DATABASE_URL. */
export type ParsedDatabaseUrl =
  | { provider: 'memory' }
  | { provider: 'fs'; root: string }
  | { provider: 'clickhouse'; remoteUrl: string }

/** Thrown for a DATABASE_URL that names a backend no shipped adapter implements. */
export class UnsupportedDatabaseUrlError extends Error {
  readonly code = 'UNSUPPORTED_DATABASE_URL'
  constructor(
    readonly url: string,
    reason: string
  ) {
    super(`Unsupported DATABASE_URL "${url}": ${reason}`)
    this.name = 'UnsupportedDatabaseUrlError'
  }
}

/**
 * Thrown when DATABASE_URL names a supported backend whose adapter package is
 * not installed (or does not export its factory). Raised only for an explicit
 * DATABASE_URL — the zero-config default may still fall back to memory.
 */
export class ProviderUnavailableError extends Error {
  readonly code = 'PROVIDER_UNAVAILABLE'
  constructor(
    readonly url: string,
    readonly packageName: string,
    reason: string,
    options?: { cause?: unknown }
  ) {
    super(
      `DATABASE_URL "${url}" needs ${packageName}, which is not available: ${reason}. ` +
        `Install ${packageName} or change DATABASE_URL. Refusing to fall back to the ` +
        `in-memory provider because writes would be silently lost.`,
      options
    )
    this.name = 'ProviderUnavailableError'
  }
}

const SUPPORTED_FORMS =
  'Supported: "./content" (@mdxdb/fs), "clickhouse://host:8123/db" (@mdxdb/clickhouse over HTTP), ' +
  '":memory:" (tests), or "do://<name>" through the mdxdb package inside a Cloudflare Worker.'

/**
 * Parse a DATABASE_URL into a provider descriptor. Never loads an adapter.
 *
 * @throws {UnsupportedDatabaseUrlError} for `sqlite://`, `libsql://`, `*.turso.io`,
 *   `chdb://`, `do://` (mdxdb's, not ours) and any other `<scheme>://` that no
 *   adapter here implements.
 */
export function parseDatabaseUrl(url?: string | null): ParsedDatabaseUrl {
  const raw = (url ?? '').trim()
  if (!raw) return { provider: 'fs', root: DEFAULT_FS_ROOT }

  if (raw === ':memory:' || raw === 'memory://') return { provider: 'memory' }

  // Turso — no adapter ships for it.
  if (raw.startsWith('libsql://') || raw.includes('.turso.io')) {
    throw new UnsupportedDatabaseUrlError(
      raw,
      `no adapter implements libsql:// (Turso). ${SUPPORTED_FORMS}`
    )
  }

  // sqlite://<path> was documented as a local SQLite file; nothing ever served it.
  // sqlite://<name> is a Durable Object alias that only mdxdb understands.
  if (raw.startsWith('sqlite://')) {
    throw new UnsupportedDatabaseUrlError(
      raw,
      'ai-database has no local SQLite adapter. "sqlite://<name>" is an alias for ' +
        '"do://<name>" (Durable Object SQLite) and is resolved by the mdxdb package inside a ' +
        `Cloudflare Worker; use "./content" for local files. ${SUPPORTED_FORMS}`
    )
  }

  // chdb://<path> was documented as embedded ClickHouse; @mdxdb/clickhouse is HTTP-only.
  if (raw.startsWith('chdb://')) {
    throw new UnsupportedDatabaseUrlError(
      raw,
      'no embedded ClickHouse (chDB) adapter exists; @mdxdb/clickhouse speaks HTTP only. ' +
        `Use "clickhouse://host:8123/db". ${SUPPORTED_FORMS}`
    )
  }

  // Durable Object SQLite is mdxdb's job; reaching this parser means it was not registered.
  if (raw.startsWith('do://')) {
    throw new UnsupportedDatabaseUrlError(
      raw,
      '"do://" is resolved by the mdxdb package: import { DB } from "mdxdb" and pass the ' +
        `Worker env (DB(schema, { env })). ${SUPPORTED_FORMS}`
    )
  }

  // Remote ClickHouse over HTTP(S): clickhouse://host:port/db
  if (raw.startsWith('clickhouse://')) {
    return { provider: 'clickhouse', remoteUrl: raw.replace('clickhouse://', 'http://') }
  }
  if (raw.startsWith('clickhouses://')) {
    return { provider: 'clickhouse', remoteUrl: raw.replace('clickhouses://', 'https://') }
  }

  // file: URLs and bare paths are the filesystem provider.
  if (raw.startsWith('file://')) return { provider: 'fs', root: raw.slice('file://'.length) || DEFAULT_FS_ROOT }
  if (raw.startsWith('file:')) return { provider: 'fs', root: raw.slice('file:'.length) || DEFAULT_FS_ROOT }

  // Any other scheme names a backend that does not exist here.
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(raw)?.[1]
  if (scheme) {
    throw new UnsupportedDatabaseUrlError(
      raw,
      `no adapter implements "${scheme}://". ${SUPPORTED_FORMS}`
    )
  }

  return { provider: 'fs', root: raw }
}
