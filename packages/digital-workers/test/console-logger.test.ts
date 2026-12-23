/** The console logger prints no field of an error that can hold a secret. */
import { inspect } from 'node:util'
import { afterEach, expect, it, vi } from 'vitest'
import { createConsoleLogger } from '../src/index.js'

afterEach(() => vi.restoreAllMocks())

const headers = { authorization: 'Bearer hidden' }

it('prints the message, code, cause and inner errors of an error, and not its request', () => {
  const print = vi.spyOn(console, 'error').mockImplementation(() => {})
  const inner = Object.assign(new Error('refused'), { headers })
  const error = new AggregateError([inner], 'all failed', { cause: inner })
  createConsoleLogger().error('Send failed', Object.assign(error, { code: 'E1', headers }), {
    id: 1,
  })
  const [text, printed, meta] = print.mock.calls[0]!
  expect(text).toBe('[ERROR] Send failed')
  expect(meta).toEqual({ id: 1 })
  expect(printed).toMatchObject({
    message: 'all failed',
    code: 'E1',
    cause: { message: 'refused' },
  })
  expect((printed as AggregateError).errors).toMatchObject([{ message: 'refused' }])
  expect(inspect(printed, { depth: 9 })).not.toContain('hidden')
})

it('prints only the text of a thrown value that is no error', () => {
  const print = vi.spyOn(console, 'error').mockImplementation(() => {})
  createConsoleLogger().error('Send failed', { message: 'refused', headers } as never)
  expect(print.mock.calls[0]![1]).toMatchObject({ message: 'refused' })
  expect(inspect(print.mock.calls, { depth: 9 })).not.toContain('hidden')
})

it('prints an error in the data of any level safely', () => {
  const logger = createConsoleLogger()
  for (const level of ['debug', 'info', 'warn'] as const) {
    const print = vi.spyOn(console, level).mockImplementation(() => {})
    logger[level]('Note', Object.assign(new Error('refused'), { headers }))
    expect(print.mock.calls[0]![1]).toMatchObject({ message: 'refused' })
    expect(inspect(print.mock.calls, { depth: 9 })).not.toContain('hidden')
  }
})

it('prints no error when there is none', () => {
  const print = vi.spyOn(console, 'error').mockImplementation(() => {})
  createConsoleLogger().error('Send failed')
  expect(print).toHaveBeenCalledWith('[ERROR] Send failed', '', '')
})

it('prints no request of an error inside the data, or of one that cannot be read', () => {
  const error = Object.assign(new Error('refused'), { headers })
  const unreadable = new Proxy(error, {
    getPrototypeOf: () => {
      throw new Error('trap')
    },
  })
  const logger = createConsoleLogger()
  for (const level of ['debug', 'info', 'warn', 'error'] as const) {
    const print = vi.spyOn(console, level).mockImplementation(() => {})
    for (const data of [{ error }, unreadable, { error: unreadable }]) {
      if (level === 'error') logger.error('Note', unreadable, data)
      else logger[level]('Note', data)
    }
    expect(print).toHaveBeenCalledTimes(3)
    const text = inspect(print.mock.calls, { depth: 9 })
    expect(text).toContain('refused')
    expect(text).not.toContain('hidden')
  }
})
