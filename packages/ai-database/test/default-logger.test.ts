/** What the package logs when nobody has set a logger */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const LEVELS = ['log', 'info', 'debug', 'warn', 'error'] as const

describe('the default logger', () => {
  let printed: Record<(typeof LEVELS)[number], ReturnType<typeof vi.spyOn>>
  beforeEach(() => {
    // The module that a new process has, before any setLogger()
    vi.resetModules()
    printed = Object.fromEntries(
      LEVELS.map((level) => [level, vi.spyOn(console, level).mockImplementation(() => {})])
    ) as typeof printed
  })
  afterEach(() => vi.restoreAllMocks())

  it('writes warnings and errors to the console, and nothing below', async () => {
    const { getLogger } = await import('../src/index.js')
    for (const level of ['debug', 'info', 'warn', 'error'] as const) getLogger()[level](level)
    expect(printed.warn.mock.calls).toEqual([['[ai-database:warn] warn']])
    expect(printed.error.mock.calls).toEqual([['[ai-database:error] error']])
    for (const level of ['log', 'info', 'debug'] as const) {
      expect(printed[level]).not.toHaveBeenCalled()
    }
  })

  it('can be replaced or silenced with what the package exports', async () => {
    const { createConsoleLogger, getLogger, noopLogger, setLogger } = await import(
      '../src/index.js'
    )
    const own = { ...noopLogger, warn: vi.fn() }
    setLogger(own)
    getLogger().warn('to my logger')
    expect(own.warn).toHaveBeenCalledWith('to my logger')

    setLogger(null)
    getLogger().error('to nobody')
    expect(printed.warn).not.toHaveBeenCalled()
    expect(printed.error).not.toHaveBeenCalled()

    setLogger(createConsoleLogger())
    getLogger().info('all levels')
    expect(printed.log).toHaveBeenCalledWith('[ai-database:info] all levels')
  })

  it('warns of a record without an embedding, and prints nothing of the record', async () => {
    const { createMemoryProvider } = await import('../src/index.js')
    const headers = { authorization: 'Bearer secret-key' }
    const store = createMemoryProvider({
      embeddingProvider: {
        embedTexts: async () => {
          throw Object.assign(new Error('rate limit'), { config: { headers } })
        },
      } as never,
    })
    await store.create('Patient', 'patient-ann', { name: 'Private name' })

    expect(printed.warn).toHaveBeenCalledOnce()
    const text = JSON.stringify(printed.warn.mock.calls, (_, value) =>
      value instanceof Error ? { ...value, text: String(value) } : value
    )
    expect(text).toContain('Patient')
    expect(text).toContain('rate limit')
    expect(text).not.toMatch(/patient-ann|Private name|secret-key/)
  })
})

describe('setLogger()', () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5))
  afterEach(() => vi.restoreAllMocks())

  it('gets or silences everything that the package logs', async () => {
    vi.resetModules()
    const print = LEVELS.map((level) => vi.spyOn(console, level).mockImplementation(() => {}))
    const { createMemoryProvider, DB, noopLogger, setLogger } = await import('../src/index.js')
    const { DatabaseServiceCore } = await import('../src/worker.js')
    const { createWorkerProvider } = await import('../src/worker/db-provider.js')
    const schema = { Note: { text: 'string', tag: '->Tag' }, Tag: { name: 'string' } } as const
    const embeddings = { Note: { fields: ['text'] } }
    const failing = Object.assign(createMemoryProvider(), {
      setEmbeddingsConfig() {
        throw new Error('settings')
      },
    })
    // Without embeddings settings
    const plain = { get: async () => null, list: async () => [] }
    const run = async () => {
      DB(schema, { provider: failing, embeddings })
      DB(schema, { provider: plain as never, embeddings })
      DB(schema, { provider: plain as never, embeddings })
      const service = new DatabaseServiceCore({ namespace: 'refused', authorize: () => false })
      createWorkerProvider(service).on('*', () => {})
      const { db } = DB(schema, { provider: createMemoryProvider() })
      for (const event of ['draft', 'resolve']) {
        ;(db as unknown as { on(event: string, handler: () => void): void }).on(event, () => {
          throw new Error('handler')
        })
      }
      const note = db.Note as unknown as { draft(data: object): Promise<unknown> }
      await note.draft({ text: 'a' })
      await settle()
    }

    const own = { ...noopLogger, warn: vi.fn(), error: vi.fn() }
    setLogger(own)
    await run()
    expect(own.warn.mock.calls.map(([text]) => text)).toEqual([
      expect.stringContaining('does not support semantic search'),
    ])
    expect(own.error.mock.calls.map(([text]) => text).sort()).toEqual([
      'Error in event handler for draft:',
      'Failed to configure embeddings on provider:',
      'on() failed on the worker',
    ])

    setLogger(null)
    await run()
    for (const level of print) expect(level).not.toHaveBeenCalled()
  })
})
