/** The retries of EventBridge on a real queue, which sends the same body again each time */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import type * as miniflareModule from 'miniflare'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'

// The one that the Workers tests use
const fromPool = createRequire(
  createRequire(import.meta.url).resolve('@cloudflare/vitest-pool-workers/config')
)
const { Miniflare } = fromPool('miniflare') as typeof miniflareModule

/** Notes what it sees, because the test cannot look into a queue */
const WORKER = `
import { EventBridge } from './event-bridge.ts'
const notes = []
let isDead = 0
export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    if (pathname === '/notes') return Response.json(notes)
    await new EventBridge(env.MAIN).emitBatch([
      { type: 'broken', data: 1 },
      { type: 'fine', data: 2 },
    ])
    return new Response('ok')
  },
  async queue(batch, env) {
    if (batch.queue !== 'main') {
      for (const { body } of batch.messages) notes.push([batch.queue, body.type, body.attempts, body.error])
      return
    }
    const refusing = { send: async () => {
      notes.push(['refused'])
      if (isDead++ < 1) throw new Error('queue is full')
    } }
    const deadLetterQueue = { none: undefined, own: env.DEAD, refusing }[env.MODE]
    const bridge = new EventBridge(env.MAIN, { maxRetries: 2, deadLetterQueue })
    bridge.on('broken', (_, event) => {
      notes.push(['tried', event.type, event.attempts])
      throw new Error('no luck')
    })
    bridge.on('fine', async (_, event) => {
      await scheduler.wait(50)
      notes.push(['tried', event.type, event.attempts])
    })
    await bridge.handleBatch(batch)
  },
}`
let script: string
beforeAll(async () => {
  const { outputFiles } = await build({
    stdin: {
      contents: WORKER,
      resolveDir: fileURLToPath(new URL('../../src', import.meta.url)),
    },
    bundle: true,
    write: false,
    format: 'esm',
  })
  script = outputFiles[0]!.text
})

let worker: miniflareModule.Miniflare | undefined
afterEach(() => worker?.dispose())

/** What happened until the last of these notes is there */
async function notesUntil(mode: string, isDone: (notes: unknown[][]) => boolean) {
  worker = new Miniflare({
    modules: true,
    script,
    compatibilityDate: '2025-01-20',
    bindings: { MODE: mode },
    queueProducers: { MAIN: 'main', DEAD: 'dead' },
    queueConsumers: {
      main: { maxRetries: 3, maxBatchTimeout: 0.1, deadLetterQueue: 'platform' },
      dead: { maxBatchTimeout: 0.1 },
      platform: { maxBatchTimeout: 0.1 },
    },
  })
  const get = (path: string) => worker!.dispatchFetch(`http://worker/${path}`)
  await get('emit')
  const read = async () => (await (await get('notes')).json()) as unknown[][]
  await vi.waitFor(async () => expect(isDone(await read())).toBe(true), {
    timeout: 30_000,
    interval: 100,
  })
  return read()
}
const has =
  (name: string, times = 1) =>
  (notes: unknown[][]) =>
    notes.filter((note) => note[0] === name).length >= times
const fine = ['tried', 'fine', 1]

it('counts the tries, and sends the event to its dead letter queue after the last', async () => {
  const notes = await notesUntil('own', has('dead'))
  expect(notes.filter((note) => note[1] === 'broken')).toEqual([
    ['tried', 'broken', 1],
    ['tried', 'broken', 2],
    ['dead', 'broken', 2, 'no luck'],
  ])
  expect(notes.filter((note) => note[1] === 'fine')).toEqual([fine])
})

it('leaves the event to the queue without a dead letter queue of its own', async () => {
  const notes = await notesUntil('none', has('platform'))
  expect(notes.filter((note) => note[1] === 'broken')).toEqual([
    ['tried', 'broken', 1],
    ['tried', 'broken', 2],
    ['tried', 'broken', 3],
    ['tried', 'broken', 4],
    // As it was sent
    ['platform', 'broken', 0, null],
  ])
})

it('tries again when the dead letter queue refuses it, without the other events', async () => {
  const notes = await notesUntil('refusing', has('refused', 2))
  expect(notes.filter((note) => note[1] !== 'fine')).toEqual([
    ['tried', 'broken', 1],
    ['tried', 'broken', 2],
    ['refused'],
    ['tried', 'broken', 3],
    ['refused'],
  ])
  expect(notes.filter((note) => note[1] === 'fine')).toEqual([fine])
})
