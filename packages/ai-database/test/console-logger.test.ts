/** What reaches the console has no field of an error that can hold a secret. */
import { inspect } from 'node:util'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryProvider, DB, type EmbeddingProvider } from '../src/index.js'
import { createConsoleLogger, getLogger, setLogger } from '../src/logger.js'
import { createWorkerProvider } from '../src/worker/db-provider.js'

/** The one of a process that sets none */
const standard = getLogger()

afterEach(() => {
  setLogger(standard)
  vi.restoreAllMocks()
})

const headers = { authorization: 'Bearer hidden' }

/** Values that hid the fields of an error from the logger, or made it throw */
const hidden = Object.assign(new Error('refused'), { headers })
const unreadable = new Proxy(hidden, {
  getPrototypeOf: () => {
    throw new Error('trap')
  },
})

describe('createConsoleLogger()', () => {
  it('prints an error without its request at every level', () => {
    for (const [level, method] of [
      ['debug', 'log'],
      ['info', 'log'],
      ['warn', 'warn'],
      ['error', 'error'],
    ] as const) {
      const print = vi.spyOn(console, method).mockImplementation(() => {})
      print.mockClear()
      const inner = Object.assign(new Error('refused'), { headers })
      const error = new AggregateError([inner], 'all failed', { cause: inner })
      createConsoleLogger()[level]('Failed:', Object.assign(error, { code: 'E1', headers }), 7)
      const [, printed, rest] = print.mock.calls[0]!
      expect(printed).toMatchObject({ message: 'all failed', code: 'E1' })
      expect((printed as AggregateError).errors).toMatchObject([{ message: 'refused' }])
      expect(rest).toBe(7)
      expect(inspect(printed, { depth: 9 })).not.toContain('hidden')
    }
  })

  it('prints no request of an error in the data, or of one that cannot be read', () => {
    const print = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const data of [{ error: hidden }, unreadable, { error: unreadable }])
      createConsoleLogger().error('Failed:', data)
    expect(print).toHaveBeenCalledTimes(3)
    expect(inspect(print.mock.calls, { depth: 9 })).toContain('refused')
    expect(inspect(print.mock.calls, { depth: 9 })).not.toContain('hidden')
  })

  it('prints only the text of a thrown value that is no error', async () => {
    const print = vi.spyOn(console, 'warn').mockImplementation(() => {})
    setLogger(createConsoleLogger())
    const embeddingProvider = { embedTexts: () => Promise.reject({ message: 'refused', headers }) }
    const store = createMemoryProvider({
      embeddingProvider: embeddingProvider as EmbeddingProvider,
    })
    await store.create('Post', 'a', { title: 'Cooking pasta' })
    expect(print.mock.calls[0]![1]).toMatchObject({ message: 'refused' })
    expect(inspect(print.mock.calls, { depth: 9 })).not.toContain('hidden')
  })
})

describe('without a logger', () => {
  const thrown = Object.assign(new Error('refused'), { headers })

  it('prints a failure of the worker without its request', async () => {
    const print = vi.spyOn(console, 'error').mockImplementation(() => {})
    const worker = { setEmbeddingsConfig: () => Promise.reject(thrown) }
    createWorkerProvider(worker as never).setEmbeddingsConfig({})
    await vi.waitFor(() => expect(print).toHaveBeenCalled())
    expect(inspect(print.mock.calls, { depth: 9 })).toContain('refused')
    expect(inspect(print.mock.calls, { depth: 9 })).not.toContain('hidden')
  })

  it('prints a failure to set the embeddings of a database without its request', async () => {
    const print = vi.spyOn(console, 'error').mockImplementation(() => {})
    const provider = createMemoryProvider()
    provider.setEmbeddingsConfig = () => {
      throw thrown
    }
    DB({ Post: { title: 'string' } }, { provider, embeddings: {} })
    await vi.waitFor(() => expect(print).toHaveBeenCalled())
    expect(inspect(print.mock.calls, { depth: 9 })).not.toContain('hidden')
  })
})
