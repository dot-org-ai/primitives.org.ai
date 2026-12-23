import { inspect } from 'node:util'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createConsoleLogger } from '@org.ai/types'
import {
  configureLogger,
  createBatch,
  getLogger,
  registerBatchAdapter,
  resetLogger,
} from '../src/index.js'
import type { BatchAdapter } from '../src/index.js'

const secret = 'sk-secret-value'
const config = { headers: { 'x-api-key': secret } }

/** An error as HTTP clients throw it, with the request in it and in its cause */
function httpError() {
  const cause = Object.assign(new TypeError('socket closed'), { code: 'ECONNRESET', config })
  return Object.assign(new RangeError('Unauthorized', { cause }), {
    code: 'E_AUTH',
    status: 401,
    config,
    toJSON: () => ({ config }),
  })
}

afterEach(() => {
  resetLogger()
  vi.restoreAllMocks()
})

/** What the console prints during this */
function printed(log: () => void) {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  log()
  return { args: spy.mock.calls[0]!, text: inspect(spy.mock.calls[0], { depth: 10 }) }
}

describe('an error in the console', () => {
  it.each([
    ['the default logger', (error: Error) => getLogger().error('failed:', error)],
    [
      'the console logger of the telemetry',
      (error: Error) => createConsoleLogger('t').error('failed', error),
    ],
  ])('has only its known fields with %s', (_, log) => {
    const error = httpError()
    const { args, text } = printed(() => log(error))
    expect(args[1]).toBeInstanceOf(Error)
    expect((args[1] as Error).stack).toBe(error.stack)
    for (const part of [
      'RangeError',
      'Unauthorized',
      'E_AUTH',
      '401',
      'socket closed',
      'ECONNRESET',
    ]) {
      expect(text).toContain(part)
    }
    expect(text).not.toContain(secret)
    expect(error).toHaveProperty('config', config)
  })

  it.each<[string, unknown, string]>([
    ['a plain object', { message: 'refused', status: 403, config }, 'refused'],
    ['a text', 'offline', 'offline'],
  ])('keeps a cause that is %s', (_, cause, part) => {
    const { text } = printed(() => getLogger().error('failed:', new Error('x', { cause })))
    expect(text).toContain(part)
    expect(text).not.toContain(secret)
  })

  it('has the inner errors of an AggregateError, and the status that the AI SDK gives', () => {
    const call = Object.assign(new Error('Overloaded'), {
      statusCode: 529,
      requestBodyValues: config,
    })
    const error = new AggregateError(
      [call, { message: 'refused', config }, 'offline'],
      'All failed'
    )
    const { text } = printed(() => getLogger().error('failed:', error))
    for (const part of ['All failed', 'Overloaded', '529', 'refused', 'offline']) {
      expect(text).toContain(part)
    }
    expect(text).not.toContain(secret)
  })

  it('has no request when it is in the data, or cannot be read', () => {
    const unreadable = new Proxy(httpError(), {
      getPrototypeOf: () => {
        throw new Error('trap')
      },
    })
    for (const data of [{ error: httpError() }, unreadable, { error: unreadable }]) {
      const { text } = printed(() => getLogger().error('failed:', data))
      expect(text).toContain('Unauthorized')
      expect(text).not.toContain(secret)
    }
  })

  it('survives causes that form a circle and getters that throw', () => {
    const error = new Error('x')
    error.cause = error
    Object.assign(error, { errors: [error, error] })
    Object.defineProperty(error, 'code', {
      get() {
        throw new Error('no')
      },
    })
    expect(printed(() => getLogger().error('failed:', error)).text).toContain('Error: x')
  })
})

describe('a thrown value in a log of ai-functions', () => {
  async function submitWith(thrown: unknown) {
    registerBatchAdapter('openai', {
      submit: () => Promise.reject(thrown),
    } as unknown as BatchAdapter)
    const batch = createBatch({ autoSubmit: true, maxItems: 1 })
    batch.add('p')
    await batch.autoSubmitPromise!.catch(() => {})
  }

  it('is whole for the logger of the host', async () => {
    const error = vi.fn()
    configureLogger({ error })
    const thrown = httpError()
    await submitWith(thrown)
    expect(error.mock.calls[0]![1]).toBe(thrown)
    const object = { status: 401, config }
    await submitWith(object)
    expect((error.mock.calls[1]![1] as Error).cause).toBe(object)
  })

  it('does not print the request of an object that is no error', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    await submitWith({ status: 401, config })
    const text = inspect(spy.mock.calls, { depth: 10 })
    expect(text).toContain('401')
    expect(text).not.toContain(secret)
  })
})
