/**
 * A `WorkerLoader` for the Node test pool whose `get()` / `load()` really
 * execute the `WorkerCode` they are handed.
 *
 * `evaluate()` from `src/evaluate.ts` runs in the Node process and calls
 * `loader.get(id, factory)`; this loader ships the resulting `WorkerCode` into
 * a small Miniflare "bridge" worker whose own `env.LOADER` is a real
 * `worker_loaders` binding. The bridge loads the code into a workerd isolate,
 * forwards the request the Node side made (`http://sandbox/execute`), and
 * returns the loaded worker's `Response` unchanged. So what `evaluate()`
 * receives is the generated worker's actual output - not a canned value, and
 * not a result borrowed from the `ai-evaluate/node` path.
 *
 * Test-only: the deployed host worker (`src/host-worker.ts`) accepts
 * `EvaluateOptions`, never a raw `WorkerCode`.
 */

import type { Miniflare } from 'miniflare'
import type { WorkerCode, WorkerLoader, WorkerStub } from '../../src/types.js'
import { COMPATIBILITY_DATE } from '../../src/shared.js'

/** Name of the bridge worker inside its Miniflare instance */
const BRIDGE_WORKER_NAME = 'ai-evaluate-loader-bridge'

/** Route on the bridge worker that loads a `WorkerCode` and runs a request */
const BRIDGE_PATH = '/load'

/**
 * The bridge worker, as plain ESM. Body: `{ id?, code, url, method }`.
 * `id` selects the cached path (`LOADER.get`), its absence the fresh one
 * (`LOADER.load`), mirroring `loadWorker()` in `src/evaluate.ts`.
 */
const BRIDGE_WORKER_SOURCE = `
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (request.method !== 'POST' || url.pathname !== '${BRIDGE_PATH}') {
      return new Response('Not Found', { status: 404 })
    }
    const { id, code, url: target, method } = await request.json()
    const stub = id ? env.LOADER.get(id, () => code) : env.LOADER.load(code)
    return stub.getEntrypoint().fetch(new Request(target, { method }))
  }
}
`

export interface LoaderBridge {
  /** A loader whose stubs run the loaded code inside workerd */
  loader: WorkerLoader
  /** Every `WorkerCode` the loader was asked to load, in order */
  loaded: WorkerCode[]
  /** Start the bridge and run a first worker in it. Call it in `beforeAll`. */
  start(): Promise<void>
  /** Tear down the bridge's Miniflare instance */
  dispose(): Promise<void>
}

/**
 * Create a loader bridge. It does not start by itself at the first script: `evaluate()` would count
 * that time as the script's, and on a busy CI machine it took more than the default 5 seconds.
 */
export function createLoaderBridge(): LoaderBridge {
  let miniflarePromise: Promise<Miniflare> | null = null
  const loaded: WorkerCode[] = []

  const launch = (): Promise<Miniflare> => {
    miniflarePromise ??= (async () => {
      const { Miniflare } = await import('miniflare')
      const miniflare = new Miniflare({
        enableDevRegistry: false,
        workers: [
          {
            config: {
              name: BRIDGE_WORKER_NAME,
              compatibilityDate: COMPATIBILITY_DATE,
              manifest: {
                mainModule: 'bridge.js',
                modules: { 'bridge.js': { type: 'esm', contents: BRIDGE_WORKER_SOURCE } },
              },
              env: { LOADER: { type: 'worker-loader' } },
            },
          },
        ],
      })
      await miniflare.ready
      return miniflare
    })()
    return miniflarePromise
  }

  const load = async (id: string | null, code: WorkerCode, url: string, method: string) => {
    if (!miniflarePromise) throw new Error('loader bridge: call start() in beforeAll')
    return (await miniflarePromise).dispatchFetch(`http://${BRIDGE_WORKER_NAME}${BRIDGE_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, code, url, method }),
    })
  }

  const stubFor = (
    id: string | null,
    resolveCode: () => WorkerCode | Promise<WorkerCode>
  ): WorkerStub => ({
    getDurableObjectClass: () => {
      throw new Error('loader bridge: Durable Object classes are not supported')
    },
    getEntrypoint: () => ({
      fetch: async (request: Request): Promise<Response> => {
        const code = await resolveCode()
        loaded.push(code)
        const response = await load(id, code, request.url, request.method)
        // Miniflare's Response is undici's; `evaluate()` only needs `.json()`
        return response as unknown as Response
      },
    }),
  })

  const loader: WorkerLoader = {
    get: (id, factory) => stubFor(id, factory),
    load: (code) => stubFor(null, () => code),
  }

  const start = async (): Promise<void> => {
    await launch()
    const first: WorkerCode = {
      compatibilityDate: COMPATIBILITY_DATE,
      mainModule: 'first.js',
      modules: { 'first.js': 'export default { fetch: () => new Response("started") }' },
    }
    const response = await load(null, first, 'http://sandbox/', 'GET')
    if ((await response.text()) !== 'started') throw new Error('loader bridge: did not start')
  }

  const dispose = async (): Promise<void> => {
    const pending = miniflarePromise
    miniflarePromise = null
    if (!pending) return
    const miniflare = await pending.catch(() => null)
    await miniflare?.dispose()
  }

  return { loader, loaded, start, dispose }
}
