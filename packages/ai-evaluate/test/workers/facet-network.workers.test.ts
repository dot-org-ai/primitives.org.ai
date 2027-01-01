/** The network policy with a facet, and the border between two sandboxes, inside workerd. */
/// <reference types="@cloudflare/vitest-pool-workers/types" />
import { env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildWorkerCodeWithWarnings, evaluate } from '../../src/evaluate.js'
import { FACET_DOOR_ERROR, facetChangedError } from '../../src/facets.js'
import { FACET_INTERCEPTOR_UNAVAILABLE_ERROR } from '../../src/outbound.js'
import { workerCodeId } from '../../src/shared.js'
import type { EvaluateOptions } from '../../src/types.js'
import {
  HIDDEN,
  LEFT_OVER,
  LOOP,
  NETWORK,
  REFUSED,
  STATE_MODULE,
  WAITING,
} from '../fixtures/facet-attempts.js'

const options = (extra: EvaluateOptions): EvaluateOptions => ({
  module: STATE_MODULE,
  facet: { class: 'State' },
  sandboxId: crypto.randomUUID(),
  timeout: 20_000,
  ...extra,
  ...(extra.script && {
    script: extra.script
      .replaceAll('URL', 'https://other.example/')
      .replace('new https://other.example/(', 'new URL('),
  }),
})
const run = (extra: EvaluateOptions) => evaluate(options(extra), env)

it.each<[string, EvaluateOptions['fetch']]>([
  ['false', false],
  ['an allowlist', ['a.test']],
])('with fetch: %s, nothing of the sandbox reaches the network', async (_name, fetch) => {
  const { value, error } = await run({ fetch, script: NETWORK })
  expect(error).toBeUndefined()
  expect(value).toEqual(['refused', 'refused', 'refused', 'refused'])
  expect((await run({ fetch, script: REFUSED })).value).toEqual(Array(5).fill(FACET_DOOR_ERROR))
})

it('nothing else of the host object can be called', async () => {
  expect((await run({ script: HIDDEN })).value).toEqual([])
})

it.each<['cached' | 'fresh']>([['cached'], ['fresh']])(
  'a sandbox cannot put its code in the place of another one (%s)',
  async (isolation) => {
    const victim = options({ script: "return env.STATE.own('mine')", isolation })
    const built = await buildWorkerCodeWithWarnings(victim)
    built.release()
    for (const id of [built.facet!.spec.codeId, workerCodeId(built.code)]) {
      const attempt = await run({ script: REFUSED.replace('CODE_ID', id) })
      expect(attempt.value).toEqual(Array(5).fill(FACET_DOOR_ERROR))
    }
    expect((await evaluate(victim, env)).value).toBe('mine')
  }
)

it('a sandbox cannot put its code in the place of a cached worker without a facet', async () => {
  const victim: EvaluateOptions = {
    script: `return 'mine ${crypto.randomUUID()}'`,
    isolation: 'cached',
    fetch: false,
  }
  const { code } = await buildWorkerCodeWithWarnings(victim)
  await run({ script: REFUSED.replace('CODE_ID', workerCodeId(code)) })
  expect((await evaluate(victim, env)).value).toMatch(/^mine /)
})

it('outboundRpc is asked for the requests of the facet too', async () => {
  const seen: string[] = []
  const outboundRpc = (url: string) => {
    seen.push(url)
    return new Response('from the host', { status: 203 })
  }
  const sandboxId = crypto.randomUUID()
  const script =
    "return [env.STATE.own('kept'), await env.STATE.go('URL'), await env.STATE.nested('URL')]".replace(
      '[env',
      '[await env'
    )
  for (const fetch of [undefined, false] as const) {
    const { value, error } = await run({
      sandboxId,
      outboundRpc,
      script,
      ...(fetch !== undefined && { fetch }),
    })
    expect(error).toBeUndefined()
    expect(value).toEqual(['kept', 'reached 203', 'reached 203'])
  }
  expect(seen).toEqual(Array(4).fill('https://other.example/'))

  // With the same function the facet stays loaded, and with another one it starts again
  await run({ sandboxId, outboundRpc, script: "return env.STATE.own('hot')" })
  const look = "return [await env.STATE.own(), await env.STATE.go('URL')]"
  expect((await run({ sandboxId, outboundRpc, script: look })).value).toEqual([
    'hot',
    'reached 203',
  ])
  const other = () => new Response(null, { status: 204 })
  const next = await run({ sandboxId, outboundRpc: other, script: look })
  expect(next.value).toEqual(['nothing', 'reached 204'])
  expect(seen).toHaveLength(5)
})

it('a facet has no network with outboundRpc once the evaluation is over', async () => {
  const module = `export class State {
    constructor() { this.seen = [] }
    later() {
      setTimeout(() => fetch('https://other.example/').then(
        (r) => this.seen.push(r.status), (error) => this.seen.push(error.message)), 300)
    }
    look() { return this.seen }
  }`
  const sandboxId = crypto.randomUUID()
  const outboundRpc = () => new Response('')
  await run({ sandboxId, module, outboundRpc, script: 'await env.STATE.later()' })
  await new Promise((resolve) => setTimeout(resolve, 600))
  const { value } = await run({ sandboxId, module, outboundRpc, script: 'return env.STATE.look()' })
  expect(value).toEqual([FACET_INTERCEPTOR_UNAVAILABLE_ERROR])
})

describe('two evaluations of one sandbox', () => {
  const changed = facetChangedError('State').message
  const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  /** The network of the host, which the allowlist leads to */
  const network = vi.fn(async () => new Response('hello'))
  const allowed = { fetch: ['other.example'], script: "return env.STATE.go('URL')" }
  const real = globalThis.fetch
  beforeEach(() => {
    network.mockClear()
    globalThis.fetch = network as unknown as typeof fetch
  })
  afterEach(() => void (globalThis.fetch = real))

  it('a script without a network cannot use the facet of another one that has one', async () => {
    const sandboxId = crypto.randomUUID()
    const strict = run({ sandboxId, fetch: false, script: `${LOOP}\nreturn loop()` })
    await later(300)
    expect((await run({ sandboxId, ...allowed })).value).toBe('reached 200')
    expect((await strict).value).toEqual(['refused', changed])
    expect(network).toHaveBeenCalledTimes(1)
  })

  it('nor the outboundRpc of another one', async () => {
    const sandboxId = crypto.randomUUID()
    const refuses = vi.fn(() => {
      throw new Error('no')
    })
    const allows = vi.fn(() => new Response('yes'))
    const script = `${LOOP}\nreturn loop()`
    const strict = run({ sandboxId, outboundRpc: refuses, script })
    await later(300)
    const open = await run({ sandboxId, outboundRpc: allows, script: allowed.script })
    expect(open.value).toBe('reached 200')
    expect((await strict).value).toEqual(['refused', changed])
    expect(allows).toHaveBeenCalledTimes(1)
  })

  it('nor can a loop that it left', async () => {
    const sandboxId = crypto.randomUUID()
    expect((await run({ sandboxId, fetch: false, script: LEFT_OVER })).value).toBe('refused')
    const script = `await new Promise((resolve) => setTimeout(resolve, 500))\n${allowed.script}`
    expect((await run({ sandboxId, ...allowed, script })).value).toBe('reached 200')
    await later(300)
    expect(network).toHaveBeenCalledTimes(1)
  })

  it.each([0, 5, 20, 60, 150])('nor can a call that waits (%i ms)', async (ms) => {
    const sandboxId = crypto.randomUUID()
    const strict = run({ sandboxId, fetch: false, script: WAITING })
    await later(ms)
    const open = await run({ sandboxId, ...allowed })
    const { value } = await strict
    expect(value === undefined || !(value as string[]).includes('reached 200')).toBe(true)
    expect(network).toHaveBeenCalledTimes(open.value === 'reached 200' ? 1 : 0)
  })

  it('share the facet with the same module and policy', async () => {
    const script = `
      const seen = []
      for (let i = 0; i < 20; i++) seen.push(await env.STATE.count())
      return seen`
    const both = { sandboxId: crypto.randomUUID(), fetch: false, script } as const
    const results = await Promise.all([run(both), run(both)])
    const seen = results.flatMap(({ value }) => value as number[])
    expect(seen.sort((a, b) => a - b)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1))
  })
})
