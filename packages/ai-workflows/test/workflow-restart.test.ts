/**
 * Hosted workflows in local workerd. An object there is dropped after about ten idle seconds,
 * and a second Miniflare on the same folder is a restart.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// Dependencies of wrangler, so that they need no entry in package.json
const require = createRequire(createRequire(import.meta.url).resolve('wrangler/package.json'))
const { Miniflare } = require('miniflare') as {
  Miniflare: new (options: object) => {
    dispatchFetch(url: string, init: object): Promise<{ json(): Promise<unknown> }>
    dispose(): Promise<void>
  }
}
const esbuild = require('esbuild') as {
  build(options: object): Promise<{ outputFiles: { text: string }[] }>
}

/** Runs the calls of one request on one session. '$0' is the ID that the first call returned. */
const CLIENT = `
import { WorkflowStateDO as Base } from './src/worker.js'
export { WorkflowService } from './src/worker.js'
export class WorkflowStateDO extends Base {
  // Looks at storage without \`rearm()\`, so that asking cannot send the event
  call(name, args) {
    if (args[0] !== 'sent?') return super.call(name, args)
    return { value: [...this.ctx.storage.kv.list({ prefix: 'history:' })].some(([, entry]) => entry.type === 'event') }
  }
}
export default {
  async fetch(request, env, ctx) {
    const calls = await request.json()
    const service = await env.WORKFLOWS.open()
    const results = []
    for (const [method, ...args] of calls) {
      if (method === 'wait') {
        results.push(await scheduler.wait(args[0]))
      } else if (method === 'waitForEvent') {
        // A slow machine runs alarms late. A lost event still ends in an empty history.
        for (let i = 0; i < 80 && !(await service.has('sent?')) ; i++) await scheduler.wait(250)
        const history = await service.getEventHistory(args[0] === '$0' ? results[0].id : args[0])
        results.push(history)
      } else if (method === 'listen') {
        const events = []
        const listener = (name, data) => void events.push([name, data])
        results.push(events)
        ctx.subscription = await service.subscribeToEvents(results[0].id, listener)
      } else {
        const id = (arg) => (arg === '$0' ? results[0].id : arg)
        try { results.push((await service[method](...args.map(id))) ?? null) }
        catch (error) { results.push({ error: error.message }) }
      }
    }
    return Response.json(results)
  },
}`

let script: string
let folder: string
beforeAll(async () => {
  const { outputFiles } = await esbuild.build({
    stdin: { contents: CLIENT, resolveDir: join(import.meta.dirname, '..'), loader: 'ts' },
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2022',
    external: ['cloudflare:*', 'node:*'],
  })
  script = outputFiles[0]!.text
  folder = await mkdtemp(join(tmpdir(), 'workflows-'))
})
afterAll(() => rm(folder, { recursive: true, force: true }))

type Call = [method: string, ...args: unknown[]]

/** Starts workerd on the folder of an earlier start, if there was one. */
async function start(name: string) {
  const scope = { tenant: name, env: 'test', ns: 'shop', branch: 'main', variant: 'control' }
  const miniflare = new Miniflare({
    name: 'host',
    modules: true,
    script,
    compatibilityDate: '2025-09-15',
    compatibilityFlags: ['nodejs_compat'],
    bindings: { WORKFLOW_SCOPE: scope },
    durableObjects: { WORKFLOW_STATE: { className: 'WorkflowStateDO', useSQLite: true } },
    durableObjectsPersist: join(folder, name),
    serviceBindings: { WORKFLOWS: { name: 'host', entrypoint: 'WorkflowService' } },
  })
  const run = async (...calls: Call[]) => {
    const body = JSON.stringify(calls)
    const response = await miniflare.dispatchFetch('http://host/', { method: 'POST', body })
    return (await response.json()) as any[]
  }
  return { run, stop: () => miniflare.dispose() }
}

async function using<T>(name: string, use: (run: Awaited<ReturnType<typeof start>>['run']) => T) {
  const host = await start(name)
  try {
    return await use(host.run)
  } finally {
    await host.stop()
  }
}

const orders = { name: 'orders', events: [{ noun: 'Order', event: 'placed' }] }

describe('while the object is idle', () => {
  // Run together, because they mostly wait
  const cases = {
    idle: [
      ['create', 'plain', { context: { total: 1 } }],
      ['wait', 25_000],
      ['getValue', '$0', 'total'],
    ],
    paused: [
      ['createFromDefinition', orders],
      ['start', '$0'],
      ['emitWithDelay', '$0', 'Order.placed', { total: 5 }, 20_000],
      ['pause', '$0'],
      ['wait', 15_000],
      ['resume', '$0'],
      ['getPendingEvents', '$0'],
      ['wait', 5000],
      ['waitForEvent', '$0'],
    ],
    due: [
      ['createFromDefinition', orders],
      ['start', '$0'],
      ['emitWithDelay', '$0', 'Order.placed', { total: 5 }, 14_000],
      ['wait', 16_000],
      ['waitForEvent', '$0'],
      ['getMetrics', '$0'],
    ],
    listener: [
      ['createFromDefinition', orders],
      ['listen'],
      ['wait', 16_000],
      ['emit', '$0', 'Order.placed', 1],
      ['wait', 200],
    ],
  } satisfies Record<string, Call[]>
  let results: Record<keyof typeof cases, any[]>

  beforeAll(async () => {
    const runs = Object.entries(cases).map(([name, calls]) =>
      using(name, async (run) => [name, await run(...(calls as Call[]))] as const)
    )
    results = Object.fromEntries(await Promise.all(runs)) as typeof results
  }, 90_000)

  it('keeps a workflow, also for a session that stays open', () => {
    expect(results.idle.at(-1)).toBe(1)
  })

  it('keeps a delayed event through pause, eviction and resume', () => {
    expect(results.paused[5]).toBeNull()
    expect(results.paused[6]).toMatchObject([{ event: 'Order.placed' }])
    expect(results.paused[8]).toMatchObject([{ event: 'Order.placed', data: { total: 5 } }])
  })

  it('sends a delayed event that comes due after the eviction', () => {
    expect(results.due[4]).toMatchObject([{ data: { total: 5 } }])
    expect(results.due[5]).toMatchObject({ eventsEmitted: 1, eventsProcessed: 1 })
    expect(results.due[5].uptime).toBeGreaterThan(15_000)
  })

  it('keeps a listener', () => {
    expect(results.listener[1]).toEqual([['Order.placed', 1]])
  })
})

describe('after a restart', () => {
  it('still has everything about each workflow', async () => {
    const reads = (id: string): Call[] =>
      ['getAll', 'list', 'count', 'getAggregateMetrics']
        .map((method): Call => [method])
        .concat(
          ['getStatus', 'getPendingEvents', 'getDefinition', 'getErrors', 'export'].map(
            (method): Call => [method, id]
          )
        )
    const [created, before] = await using('restart', async (run) => {
      const [{ id }] = await run(
        [
          'createFromDefinition',
          { ...orders, schedules: [{ type: 'hour' }], initialContext: { total: 0, list: [1] } },
        ],
        ['start', '$0'],
        ['emit', '$0', 'Order.placed', { total: 5 }],
        ['setState', '$0', 'total', 5],
        ['emitWithDelay', '$0', 'Order.placed', { total: 6 }, 3_600_000],
        ['clone', '$0', 'copy'],
        ['create', 'gone'],
        ['create', 'stopped']
      )
      await run(['listByName', 'gone']).then(([ids]) => run(['destroyBatch', ids]))
      return [id, await run(...reads(id))] as const
    })
    const after = await using('restart', (run) => run(...reads(created)))
    expect(after).toEqual(before)
    expect(after[2]).toBe(3)
    expect(after[0].map((info: { name: string }) => info.name)).toEqual([
      'orders',
      'copy',
      'stopped',
    ])
  })

  it('sends events and runs schedules that came due while it was down, once', async () => {
    const id = await using('down', async (run) => {
      const [workflow] = await run(
        ['createFromDefinition', { ...orders, schedules: [{ type: 'second' }] }],
        ['start', '$0'],
        ['emitWithDelay', '$0', 'Order.placed', 1, 1500]
      )
      return workflow.id as string
    })
    await new Promise((resolve) => setTimeout(resolve, 10_000))
    // Local workerd loses alarms when it stops. The first call sets the alarm again.
    const [, , state] = await using('down', (run) =>
      run(['has', id], ['wait', 1000], ['getState', id])
    )
    const names = state.history.map((entry: { name: string }) => entry.name)
    expect(names.filter((name: string) => name === 'Order.placed')).toHaveLength(1)
    // The ten runs that were missed count as one. A slow machine adds some while it is up.
    expect(names.filter((name: string) => name === 'second').length).toBeLessThanOrEqual(7)
    expect(names).toContain('second')
  }, 60_000)
})
