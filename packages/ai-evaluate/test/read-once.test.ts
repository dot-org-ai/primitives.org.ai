/** An option that protects must count however the caller gives it, and as it was at the call. */
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { evaluate as evaluateInWorker } from '../src/evaluate.js'
import { createLocalRuntime, dispose, evaluate as evaluateInNode } from '../src/node.js'
import type { EvaluateOptions, EvaluateResult } from '../src/types.js'
import { INVALID_FETCH_ERROR } from '../src/validation.js'
import { createLoaderBridge } from './helpers/loader-bridge.js'

let requests = 0
const server = createServer((_, response) => {
  requests++
  response.end('reached')
})
const bridge = createLoaderBridge()
const runtime = createLocalRuntime()
let script = ''

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  script = `return (await fetch('http://127.0.0.1:${port}/')).text()`
  await bridge.start()
}, 60_000)
afterAll(async () => {
  server.close()
  await Promise.all([bridge.dispose(), runtime.dispose(), dispose()])
})
beforeEach(() => {
  requests = 0
  bridge.loaded.length = 0
})

type Evaluate = (options: EvaluateOptions) => Promise<EvaluateResult>
const withLoader = () => ({ loader: bridge.loader })
const entries: [string, Evaluate][] = [
  ['ai-evaluate', (options) => evaluateInWorker(options, withLoader())],
  ['ai-evaluate/node', (options) => evaluateInNode(options)],
  ['ai-evaluate/node with a loader', (options) => evaluateInNode(options, withLoader())],
  ['createLocalRuntime()', (options) => runtime.evaluate(options)],
]

/** The ways to give an option that a spread or JSON.stringify() does not see */
const hidden: [string, (options: EvaluateOptions) => EvaluateOptions][] = [
  ['inherited', (options) => Object.create(options) as EvaluateOptions],
  [
    'from a getter of a class',
    (options) => {
      class Options {}
      for (const [key, value] of Object.entries(options)) {
        Object.defineProperty(Options.prototype, key, { get: () => value })
      }
      return new Options()
    },
  ],
  [
    'not enumerable',
    (options) => {
      const result = {}
      for (const [key, value] of Object.entries(options))
        Object.defineProperty(result, key, { value })
      return result
    },
  ],
  ['next to a toJSON()', (options) => Object.assign({ toJSON: () => ({ script }) }, options)],
]

describe.each(entries)('%s', (_, evaluate) => {
  it('reaches the server without `fetch`', async () => {
    expect(await evaluate({ script })).toMatchObject({ success: true, value: 'reached' })
    expect(requests).toBe(1)
  })

  it.each(hidden)('follows options that are %s', async (_, hide) => {
    const result = await evaluate(hide({ script, fetch: false }))
    expect(result).toMatchObject({ success: false, error: expect.stringMatching(/not permitted/) })
    expect(requests).toBe(0)
  })

  it.each([['return 1'], [['return 1']], [1], [null], [undefined]])(
    'refuses %j as the options',
    async (options) => {
      const error = 'options must be an object'
      expect(await evaluate(options as unknown as EvaluateOptions)).toMatchObject({
        success: false,
        error,
      })
    }
  )

  it('leaves out a module or a dependency that is undefined', async () => {
    const none = undefined as unknown as string
    const options = { modules: { 'a.js': none }, dependencies: { lodash: none } }
    expect(await evaluate({ script: 'return 1', ...options })).toMatchObject({ value: 1 })
  })

  it('reads `fetch` once', async () => {
    let reads = 0
    const options = {
      script,
      get fetch() {
        return reads++ > 0
      },
    }
    expect((await evaluate(options)).success).toBe(false)
    expect({ reads, requests }).toEqual({ reads: 1, requests: 0 })
  })

  it('answers with an error when an option cannot be read', async () => {
    const options = {
      script,
      get fetch(): boolean {
        throw new Error('no fetch today')
      },
    }
    expect(await evaluate(options)).toMatchObject({ success: false, error: 'no fetch today' })
  })

  it.each(hidden)('refuses a wrong `limits`, `timeout` or `fetch` that is %s', async (_, hide) => {
    const wrong = (() => 1) as unknown as number
    for (const [options, error] of [
      [{ fetch: wrong as unknown as false }, INVALID_FETCH_ERROR],
      [{ timeout: wrong }, 'timeout must be a number'],
      [{ limits: wrong as unknown as object }, 'limits must be an object'],
      [{ limits: hide({ cpuMs: wrong } as object) as object }, 'limits.cpuMs must be a number'],
    ] as [EvaluateOptions, string][]) {
      expect(await evaluate(hide({ script, ...options }))).toMatchObject({ success: false, error })
    }
    expect(requests).toBe(0)
  })
})

describe('a list of hosts in ai-evaluate/node', () => {
  const lists: [string, () => string[]][] = [
    ['with its own toJSON()', () => Object.assign(['a.test'], { toJSON: () => undefined })],
    ['with a toJSON() that allows more', () => Object.assign(['a.test'], { toJSON: () => true })],
    [
      'with its own iterator',
      () => Object.assign(['a.test'], { [Symbol.iterator]: () => ['127.0.0.1'].values() }),
    ],
    [
      'in a Proxy',
      () =>
        new Proxy(['a.test'], {
          get: (list, key, self) =>
            key === 'toJSON' ? () => undefined : Reflect.get(list, key, self),
        }),
    ],
  ]
  it.each(lists)('counts %s', async (_, list) => {
    for (const evaluate of [evaluateInNode, runtime.evaluate]) {
      const result = await evaluate({ script, fetch: list() })
      expect(result.error).toMatch(/not in allowlist/)
    }
    expect(requests).toBe(0)
  })

  it('does not see a change after the call', async () => {
    const cold = createLocalRuntime() // Takes the longest until it sends the options
    for (const evaluate of [evaluateInNode, cold.evaluate]) {
      const fetch = ['a.test']
      const result = evaluate({ script, fetch })
      fetch.push('127.0.0.1')
      expect((await result).error).toMatch(/not in allowlist/)
    }
    await cold.dispose()
    expect(requests).toBe(0)
  })
})

describe('limits in ai-evaluate', () => {
  it.each(hidden)('reach the loader when they are %s', async (_, hide) => {
    const limits = hide({ cpuMs: 50, subRequests: 2 } as object) as object
    await evaluateInWorker(hide({ script: 'return 1', limits }), withLoader())
    expect(bridge.loaded[0]?.limits).toEqual({ cpuMs: 50, subRequests: 2 })
  })

  it('reach the loader also with a name that this package does not know', async () => {
    const limits = { cpuMs: 50, memoryMb: 64 }
    await evaluateInWorker({ script: 'return 1', limits }, withLoader())
    expect(bridge.loaded[0]?.limits).toEqual(limits)
  })
})
