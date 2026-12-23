/** The default logger prints no field of an error that can hold a secret. */
import { inspect } from 'node:util'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { consoleLogger, resetLogger, setLogger } from '../src/logger.js'
import { clearEventHandlers, on, send } from '../src/index.js'

afterEach(() => {
  resetLogger()
  clearEventHandlers()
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

describe('consoleLogger', () => {
  it('prints an error without its request at every level', () => {
    for (const level of ['log', 'warn', 'error'] as const) {
      const print = vi.spyOn(console, level).mockImplementation(() => {})
      const inner = Object.assign(new Error('refused'), { headers })
      const error = new AggregateError([inner], 'all failed', { cause: inner })
      consoleLogger[level]('Failed:', Object.assign(error, { code: 'E1', headers }))
      const printed = print.mock.calls[0]![1] as AggregateError
      expect(printed).toMatchObject({ message: 'all failed', code: 'E1' })
      expect(printed.errors).toMatchObject([{ message: 'refused' }])
      expect(inspect(printed, { depth: 9 })).not.toContain('hidden')
    }
  })

  it('prints no request of an error in the data, or of one that cannot be read', () => {
    for (const level of ['log', 'warn', 'error'] as const) {
      const print = vi.spyOn(console, level).mockImplementation(() => {})
      for (const data of [{ error: hidden }, unreadable, { error: unreadable }])
        consoleLogger[level]('Failed:', data)
      expect(print).toHaveBeenCalledTimes(3)
      expect(inspect(print.mock.calls, { depth: 9 })).toContain('refused')
      expect(inspect(print.mock.calls, { depth: 9 })).not.toContain('hidden')
    }
  })

  it('prints data as it is', () => {
    const print = vi.spyOn(console, 'log').mockImplementation(() => {})
    const data = { count: 1 }
    consoleLogger.log('Done', data)
    expect(print.mock.calls[0]![1]).toBe(data)
  })
})

describe('an event handler that throws a value that is no error', () => {
  it('has only the text of the value in the console', async () => {
    const print = vi.spyOn(console, 'error').mockImplementation(() => {})
    on.Order.placed(() => {
      throw { message: 'refused', headers }
    })
    await send('Order.placed', {})
    expect(print.mock.calls[0]![1]).toMatchObject({ message: 'refused' })
    expect(inspect(print.mock.calls, { depth: 9 })).not.toContain('hidden')
  })

  it('gives a logger of the host an error with the value as its cause', async () => {
    const error = vi.fn()
    setLogger({ log: vi.fn(), warn: vi.fn(), error })
    const thrown = { message: 'refused', headers }
    on.Order.placed(() => {
      throw thrown
    })
    await send('Order.placed', {})
    expect(error.mock.calls[0]![1]).toBeInstanceOf(Error)
    expect(error.mock.calls[0]![1].cause).toBe(thrown)
  })
})
