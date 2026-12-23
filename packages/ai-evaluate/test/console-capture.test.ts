/** What the sandbox puts in the logs, and what it passes on to the console of the host. */
import { readFile } from 'node:fs/promises'
import { inspect } from 'node:util'
import { describe, expect, it, vi } from 'vitest'
import { SCAFFOLD_TEMPLATE, WORKER_TEMPLATE } from '../src/static/index.js'
import { CONSOLE_CAPTURE, generateSDKCode } from '../src/worker-template/index.js'

/** Run the capture code with a console of our own, after this code */
function capture(before = '') {
  const host = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() }
  const logs: Array<{ message: string }> = []
  const sandbox = { ...host }
  const code = `${before}\n${CONSOLE_CAPTURE}`
  new Function('console', 'logs', code)(sandbox, logs)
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

describe('an error inside other data', () => {
  const headers = { key: 's3cret' }
  const error = Object.assign(new Error('offline'), { headers })

  it('goes to the host as its stack', () => {
    const { host, sandbox } = capture()
    const loop: Record<string, unknown> = { error, list: [1, { error }], ok: { a: 1 } }
    loop['self'] = loop
    sandbox.error('Failed:', loop, [error])
    const [, data, list] = host.error.mock.calls[0]!
    expect(data).toMatchObject({
      error: error.stack,
      list: [1, { error: error.stack }],
      ok: { a: 1 },
    })
    expect(data.self).toBe(data)
    expect(list).toEqual([error.stack])
    expect(loop['error']).toBe(error)
  })

  it('is found under a symbol and as a field of a list', () => {
    const { host, sandbox } = capture()
    sandbox.error({ [Symbol('s')]: error }, Object.assign([1], { error }))
    const text = inspect(host.error.mock.calls, { depth: 9 })
    expect(text.match(/offline/g)).toHaveLength(2)
    expect(text).not.toContain('s3cret')
  })

  it('is left out when it is too deep to look at', () => {
    const { host, sandbox } = capture()
    let value: unknown = error
    for (let i = 0; i < 20_000; i++) value = { value }
    sandbox.error(value)
    const text = inspect(host.error.mock.calls, { depth: 30 })
    expect(text).toContain('[nested too deeply]')
    expect(text).not.toContain('s3cret')
  })

  it('changes nothing without an error, and calls no getter', () => {
    const { host, sandbox } = capture()
    const get = vi.fn()
    const data = Object.defineProperty({ a: [1] }, 'lazy', { get })
    sandbox.log(data)
    expect(host.log.mock.calls[0]![0]).toBe(data)
    expect(get).not.toHaveBeenCalled()
  })
})

it('passes only the message, code and status of a thrown object on', async () => {
  const code = generateSDKCode()
  const { host, logs, sandbox } = capture(`${code}\nconsole.on = on; console.send = send;`)
  const { on, send } = sandbox as unknown as {
    on: { Order: { placed: (handler: () => void) => void } }
    send: (event: string, data: object) => Promise<void>
  }
  const thrown = {
    message: 'refused by https://u:s3cret@h',
    status: 403,
    config: { key: 's3cret' },
  }
  on.Order.placed(() => {
    throw thrown
  })
  await send('Order.placed', {})
  expect(host.error).toHaveBeenCalledExactlyOnceWith(
    'Error in handler for Order.placed:',
    'refused by https://h (status 403)'
  )
  // The caller of evaluate() gets it as before
  expect(logs[0]!.message).toContain('"status":403')
})

it.each([
  // Only the quote that opened the address closes it
  [`{"url":"https://tok')s3cret@h"}`, '{"url":"https://h"}'],
  [`"https://me:12',s3cret@h"`, '"https://h"'],
  [`{"url":"https://me:p@ss'),s3cret@h"}`, '{"url":"https://h"}'],
  ['{"url":"https://me:12\\"\\"s3cret@h"}', '{"url":"https://h"}'],
  ['{\\"url\\":\\"https://me:12\\"\\"s3cret@h\\"}', '{\\"url\\":\\"https://h\\"}'],
  ['{\\"url\\":\\"https://me:12",s3cret@h\\"}', '{\\"url\\":\\"https://h\\"}'],
  // A password after git@, which is no path
  ['ssh://git@x.com:s3cret@h/a', 'ssh://h/a'],
  ['{"url":"https://\\",s3cret@h"}', '{"url":"https://h"}'],
  ['"https://"",s3cret@h"', '"https://h"'],
  ['git+ssh://git@x.com:s3/cret@h', 'git+ssh://h'],
  ['git+ssh://git@x.com:a/b s3cret@h', 'git+ssh://h'],
  ['ssh://git@x.com:s3 cret@h', 'ssh://h'],
])('passes no login on for %s', (text, shown) => {
  const { host, sandbox } = capture()
  sandbox.error(Object.assign(new Error('a'), { stack: text }))
  expect(host.error).toHaveBeenCalledExactlyOnceWith(shown)
})

it.each(['scaffold.mjs', 'index.mjs'])('is the same in the published %s', async (file) => {
  const text = await readFile(new URL(`../public/${file}`, import.meta.url), 'utf8')
  expect(text).toContain(CONSOLE_CAPTURE)
  expect(text.match(/captureConsole = /g)).toHaveLength(1)
})

it('passes the cause of an error on, and no login of an address', () => {
  const { host, sandbox } = capture()
  const cause = Object.assign(new Error('connect to https://me@x.com:s3/cret@h'), {
    code: 'ECONNREFUSED',
  })
  sandbox.error(new TypeError('fetch of https://u:s3cret@h failed', { cause }))
  sandbox.error(new Error('a', { cause: { headers: 's3cret' } }))
  sandbox.error(new Error('git+ssh://git@h:org/repo.git from a@b.c'))
  sandbox.error(new Error('{"url":"https://u:s3cret@h","to":"http://h2:80","mail":"a@b.co"}'))
  const [first, second, git, third] = host.error.mock.calls.map(([text]) => String(text))
  expect(first).toMatch(/^TypeError: fetch of https:\/\/h failed\n +at /)
  expect(first).toMatch(/\nCause: ECONNREFUSED: connect to https:\/\/h$/)
  expect(second).not.toMatch(/Cause|s3cret/)
  expect(git).toContain('git+ssh://h:org/repo.git from a@b.c')
  expect(third).toContain('{"url":"https://h","to":"http://h2:80","mail":"a@b.co"}')
})
