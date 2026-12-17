import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryProvider } from '../src/memory-provider.js'
import { DB, setProvider } from '../src/schema.js'
import { DB as schemaDB, setNLQueryGenerator, resolveProvider } from '../src/schema/index.js'

const adapters = vi.hoisted(() => ({
  fs: vi.fn(),
  sqlite: vi.fn(),
  clickhouse: vi.fn(),
}))
vi.mock('@mdxdb/fs', () => ({ createFsProvider: adapters.fs }))
vi.mock('@mdxdb/sqlite', () => ({ createSqliteProvider: adapters.sqlite }))
vi.mock('@mdxdb/clickhouse', () => ({ createClickhouseProvider: adapters.clickhouse }))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('DATABASE_URL provider selection', () => {
  async function resolve(url: string | undefined) {
    setProvider(null)
    vi.stubEnv('DATABASE_URL', url)
    return resolveProvider()
  }

  it.each([
    [undefined, 'fs', { root: './content' }],
    ['./docs', 'fs', { root: './docs' }],
    ['sqlite:///data', 'sqlite', { url: 'file:/data/.db/index.sqlite' }],
    ['libsql://db.turso.io', 'sqlite', { url: 'libsql://db.turso.io' }],
    ['chdb://./docs', 'clickhouse', { mode: 'chdb', url: './docs/.db/clickhouse' }],
    ['clickhouse://host:8123/db', 'clickhouse', { mode: 'http', url: 'https://host:8123/db' }],
  ] as const)('routes %s to %s', async (url, kind, options) => {
    const provider = createMemoryProvider()
    const adapter = adapters[kind].mockReturnValueOnce(provider)
    expect(await resolve(url)).toBe(provider)
    expect(adapter).toHaveBeenCalledWith(options)
  })

  it('falls back to usable memory storage if an optional adapter fails', async () => {
    adapters.sqlite.mockRejectedValueOnce(new Error('unavailable'))
    const provider = await resolve('sqlite://./docs')
    expect(adapters.sqlite).toHaveBeenCalledOnce()
    await provider.create('Post', '1', { title: 'offline' })
    expect(await provider.get('Post', '1')).toMatchObject({ title: 'offline' })
  })

  it('keeps one memory provider until explicitly replaced', async () => {
    const provider = await resolve(':memory:')
    expect(await resolveProvider()).toBe(provider)
    const other = createMemoryProvider()
    setProvider(other)
    expect(await resolveProvider()).toBe(other)
  })
})

describe('schema-scoped providers', () => {
  const schema = { Post: { title: 'string' } } as const

  it('retries a failed initialization and shares concurrent reads across both entry points', async () => {
    setProvider(createMemoryProvider())
    const local = createMemoryProvider()
    await local.create('Post', '1', { title: 'local' })
    const provider = vi.fn(async () => local).mockRejectedValueOnce(new Error('retry'))
    const db = schemaDB(schema, { provider })
    expect(provider).not.toHaveBeenCalled()
    await expect(db.Post.list()).rejects.toThrow('retry')
    const [rows, tagged] = await Promise.all([db.Post.list(), db.Post`list all`])
    expect(rows).toMatchObject([{ title: 'local' }])
    expect(tagged.results).toEqual(rows)
    expect(provider).toHaveBeenCalledTimes(2)
    expect(await DB(schema).Post.list()).toEqual([])
  })

  it('uses the same generator and injected provider for planned queries', async () => {
    const local = createMemoryProvider()
    await local.create('Post', '1', { title: 'local' })
    const db = DB(schema, { provider: local })
    setNLQueryGenerator(async () => ({ interpretation: 'planned', confidence: 1, types: ['Post'] }))
    expect(await db.ask`posts`).toMatchObject({
      interpretation: 'planned',
      results: [{ title: 'local' }],
    })
  })
})
