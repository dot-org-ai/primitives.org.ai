/** The network policy with a facet, and the border between two sandboxes, inside workerd. */
/// <reference types="@cloudflare/vitest-pool-workers/types" />
import { env } from 'cloudflare:test'
import { expect, it } from 'vitest'
import { buildWorkerCodeWithWarnings, evaluate } from '../../src/evaluate.js'
import { FACET_DOOR_ERROR } from '../../src/facets.js'
import { workerCodeId } from '../../src/shared.js'
import type { EvaluateOptions } from '../../src/types.js'
import { HIDDEN, NETWORK, REFUSED, STATE_MODULE } from '../fixtures/facet-attempts.js'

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

  // The next evaluation finds the same facet, and its own function answers
  await run({ sandboxId, outboundRpc, script: "return env.STATE.own('hot')" })
  const next = await run({
    sandboxId,
    outboundRpc: () => new Response(null, { status: 204 }),
    script: "return [await env.STATE.own(), await env.STATE.go('URL')]",
  })
  expect(next.value).toEqual(['hot', 'reached 204'])
  expect(seen).toHaveLength(4)
})

it('a facet has no network with outboundRpc once the evaluation is over', async () => {
  const module = `export class State {
    constructor() { this.seen = [] }
    later() {
      setTimeout(() => fetch('https://other.example/').then(
        (r) => this.seen.push(r.status), () => this.seen.push('refused')), 300)
    }
    look() { return this.seen }
  }`
  const sandboxId = crypto.randomUUID()
  const outboundRpc = () => new Response('')
  await run({ sandboxId, module, outboundRpc, script: 'await env.STATE.later()' })
  await new Promise((resolve) => setTimeout(resolve, 600))
  const { value } = await run({ sandboxId, module, outboundRpc, script: 'return env.STATE.look()' })
  expect(value).toEqual(['refused'])
})
