/**
 * `miniflare` for the Node suite (an alias in vitest.config.ts): the real one, with
 * offline-worker.ts as the outbound service of each worker. A test that starts a program of its own,
 * such as node-exit.test.ts, gets the package itself.
 */
import { createRequire } from 'node:module'
import type * as MiniflareModule from 'miniflare'
import { OFFLINE_WORKER, OFFLINE_WORKER_SOURCE } from './offline-worker.js'

const real = createRequire(import.meta.url)('miniflare') as typeof MiniflareModule
type Options = Extract<
  ConstructorParameters<typeof real.Miniflare>[0],
  { workers: { config: unknown }[] }
>

/** What the runtimes of this file were refused; offline.ts reads it after each test */
export const refused: string[] = []

export class Miniflare extends real.Miniflare {
  constructor(options: Options) {
    super({
      ...options,
      workers: [
        ...options.workers.map((worker) => ({
          ...worker,
          dev: { ...worker.dev, outboundService: { type: 'worker', worker: OFFLINE_WORKER } },
        })),
        {
          config: {
            name: OFFLINE_WORKER,
            type: 'worker',
            compatibilityDate: '2026-01-01',
            manifest: {
              mainModule: 'offline.js',
              modules: { 'offline.js': { type: 'esm', contents: OFFLINE_WORKER_SOURCE } },
            },
            env: {
              REPORT: {
                type: 'fetcher',
                handler: async (request: Request) => {
                  refused.push(await request.text())
                  return new real.Response()
                },
              },
            },
          },
        },
      ],
    } as Options)
  }
}
