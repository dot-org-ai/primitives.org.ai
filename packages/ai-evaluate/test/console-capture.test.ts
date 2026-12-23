/** What the sandbox puts in the logs, and what it passes on to the console of the host. */
import { expect, it, vi } from 'vitest'
import { SCAFFOLD_TEMPLATE, WORKER_TEMPLATE } from '../src/static/index.js'
import { CONSOLE_CAPTURE } from '../src/worker-template/index.js'

/** Run the capture code with a console of our own */
function capture() {
  const host = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() }
  const logs: Array<{ message: string }> = []
  const sandbox = { ...host }
  new Function('console', 'logs', CONSOLE_CAPTURE)(sandbox, logs)
  return { host, logs, sandbox }
}

it('passes an error on with its stack, and without its other fields', () => {
  const { host, logs, sandbox } = capture()
  const error = Object.assign(new TypeError('offline'), { headers: { key: 's3cret' } })
  const data = { a: 1 }
  sandbox.error('Failed:', error, data)
  expect(host.error).toHaveBeenCalledExactlyOnceWith('Failed:', error.stack, data)
  expect(error.stack).toMatch(/^TypeError: offline\n +at /)
  expect(logs).toMatchObject([{ message: 'Failed: TypeError: offline {"a":1}' }])
})

it('does not throw for a value that cannot be read', () => {
  const { host, logs, sandbox } = capture()
  const trap = () => {
    throw new Error('trap')
  }
  sandbox.error(new Proxy({}, { get: trap, getPrototypeOf: trap }))
  sandbox.error(Object.defineProperty(new Error('odd'), 'stack', { get: trap }))
  expect(logs.map(({ message }) => message)).toEqual(['[a value without a text]', 'Error: odd'])
  expect(host.error.mock.calls).toEqual([['[a value without a text]'], ['Error: odd']])
})

it('is the same in the static templates', () => {
  expect(SCAFFOLD_TEMPLATE).toContain(CONSOLE_CAPTURE)
  expect(WORKER_TEMPLATE).toContain(CONSOLE_CAPTURE)
})
