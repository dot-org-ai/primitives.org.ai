/** The `fetch` policy holds for a sandbox with a facet, and no sandbox reaches another one. */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { FACET_DOOR_ERROR, facetChangedError } from '../src/facets.js'
import { createLocalRuntime, type LocalRuntime } from '../src/node.js'
import { createReplSession } from '../src/repl.js'
import type { EvaluateOptions } from '../src/types.js'
import {
  HIDDEN,
  LEFT_OVER,
  LOOP,
  NETWORK,
  REFUSED,
  STATE_MODULE,
  WAITING,
} from './fixtures/facet-attempts.js'

let calls = 0
let server: Server
let url: string
let runtime: LocalRuntime
beforeAll(async () => {
  server = createServer((_request, response) => {
    calls++
    response.end('hello')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  runtime = createLocalRuntime()
})
afterAll(async () => {
  await runtime.dispose()
  server.close()
})
beforeEach(() => void (calls = 0))

const run = ({ script, ...options }: EvaluateOptions) =>
  runtime.evaluate({
    module: STATE_MODULE,
    facet: { class: 'State' },
    sandboxId: crypto.randomUUID(),
    timeout: 20_000,
    ...options,
    ...(script && { script: script.replaceAll('URL', url).replace(`new ${url}(`, 'new URL(') }),
  })

it.each<[string, EvaluateOptions['fetch']]>([
  ['false', false],
  ['null', null],
  ['an allowlist', ['a.test']],
])('with fetch: %s, nothing of the sandbox reaches the network', async (_name, fetch) => {
  const network = await run({ fetch, script: NETWORK })
  expect(network.error).toBeUndefined()
  expect(network.value).toEqual(['refused', 'refused', 'refused', 'refused'])
  const refused = await run({ fetch, script: REFUSED })
  expect(refused.value).toEqual(Array(5).fill(FACET_DOOR_ERROR))
  expect(calls).toBe(0)
})

it('without a policy, the script, the facet and its facet reach the network', async () => {
  const { value } = await run({ script: NETWORK })
  // Not the socket: the guard that keeps this suite offline takes none
  expect((value as string[]).slice(0, 3)).toEqual(['reached 200', 'reached 200', 'reached 200'])
  expect(calls).toBe(3)
})

it('the same holds for a test', async () => {
  const tests = `it('tries', async () => {
    const said = await (async () => { ${REFUSED.replaceAll('URL', url)} })()
    expect(said).toEqual(Array(5).fill(${JSON.stringify(FACET_DOOR_ERROR)}))
  })`
  const result = await run({ fetch: false, tests })
  expect(result.testResults, result.error).toMatchObject({ passed: 1, failed: 0 })
  expect(calls).toBe(0)
})

it('nothing else of the host object can be called, and a facet has no binding to it', async () => {
  expect((await run({ script: HIDDEN })).value).toEqual([])
  expect((await run({ script: 'return env.STATE.bindings()' })).value).toEqual([])
})

it('a script cannot reach another facet of the sandbox', async () => {
  const sandboxId = 'two-facets'
  const module = STATE_MODULE.replace('class State', 'class Other')
  await run({
    sandboxId,
    module,
    facet: { class: 'Other' },
    script: "return env.OTHER.own('kept')",
  })
  expect((await run({ sandboxId, script: REFUSED })).value).toEqual(Array(5).fill(FACET_DOOR_ERROR))
  const after = { sandboxId, module, facet: { class: 'Other' }, script: 'return env.OTHER.own()' }
  expect((await run(after)).value).toBe('kept')
})

const changed = facetChangedError('State').message
const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

it('a script without a network cannot use the facet of another evaluation that has one', async () => {
  const sandboxId = 'at-once'
  const strict = run({ sandboxId, fetch: false, script: `${LOOP}\nreturn loop()` })
  await later(300)
  const open = await run({ sandboxId, script: "return env.STATE.go('URL')" })
  expect(open.value).toBe('reached 200')
  expect((await strict).value).toEqual(['refused', changed])
  expect(calls).toBe(1)
})

it('nor can a loop that it left', async () => {
  const sandboxId = 'left-over'
  expect((await run({ sandboxId, fetch: false, script: LEFT_OVER })).value).toBe('refused')
  const open = await run({
    sandboxId,
    script: `await new Promise((resolve) => setTimeout(resolve, 500))\nreturn env.STATE.go('URL')`,
  })
  expect(open.value).toBe('reached 200')
  await later(300)
  expect(calls).toBe(1)
})

it.each([0, 5, 20, 60, 150])('nor can a call that waits (%i ms)', async (ms) => {
  const sandboxId = `waiting-${ms}`
  const strict = run({ sandboxId, fetch: false, script: WAITING })
  await later(ms)
  const open = await run({ sandboxId, script: "return env.STATE.go('URL')" })
  const { value } = await strict
  expect(value === undefined || !(value as string[]).includes('reached 200')).toBe(true)
  // The strict one can also be the later one: then the open one gets the error
  expect(calls).toBe(open.value === 'reached 200' ? 1 : 0)
})

it('evaluations with the same module and policy share the facet at the same time', async () => {
  const script = `
    const seen = []
    for (let i = 0; i < 20; i++) seen.push(await env.STATE.count())
    return seen`
  const options = { sandboxId: 'shared', fetch: false, script } as const
  const results = await Promise.all([run(options), run(options), run(options)])
  const seen = results.flatMap(({ value }) => value as number[])
  expect(seen.sort((a, b) => a - b)).toEqual(Array.from({ length: 60 }, (_, i) => i + 1))
})

it('a facet gets the env of the evaluation, and keeps running with the same one', async () => {
  const module = `export class State {
    constructor(ctx, env) { this.env = env }
    look() { return [this.env.WHO, (this.n = (this.n ?? 0) + 1)] }
  }`
  const look = async (WHO: string) =>
    (await run({ sandboxId: 'env', module, env: { WHO }, script: 'return env.STATE.look()' })).value
  expect(await look('one')).toEqual(['one', 1])
  expect(await look('one')).toEqual(['one', 2])
  expect(await look('two')).toEqual(['two', 1])
})

it('functions go to a facet and back', async () => {
  const module = `export class State {
    twice(fn) { return fn(2) }
    adder(a) { return (b) => a + b }
  }`
  const script = `
    const add = await env.STATE.adder(1)
    return [await env.STATE.twice((n) => n * 2), await add(2)]`
  expect((await run({ module, script })).value).toEqual([4, 3])
})

it('a REPL session without a network keeps to that', async () => {
  const session = await createReplSession({ allowNetwork: false })
  try {
    const script = REFUSED.replaceAll('URL', url)
    const { value, error } = await session.eval(`await (async () => { ${script} })()`)
    expect(error).toBeUndefined()
    // Its facet has another name, so that is one more that the script may not call
    expect(value).toEqual(Array(5).fill(FACET_DOOR_ERROR))
    expect(calls).toBe(0)
  } finally {
    await session.close()
  }
})
