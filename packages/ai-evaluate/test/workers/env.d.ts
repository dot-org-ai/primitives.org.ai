/**
 * Type `import { env } from 'cloudflare:test'` as the sandbox environment.
 *
 * `@cloudflare/vitest-pool-workers` types `env` as `Cloudflare.Env`; merging
 * `SandboxEnv` into it gives `env.loader` its real type. `PING`, `TAIL`,
 * `KV` and `SANDBOX_HOST` are the extra bindings wrangler.test.jsonc declares
 * for the `bindings`, `tails` and `facet` tests.
 */
import type { SandboxEnv, TestServiceBinding } from '../../src/types.js'
import type { TailEventSummary } from './ping-worker.js'

declare global {
  namespace Cloudflare {
    interface Env extends SandboxEnv {
      /** Service binding to this worker's own `Ping` WorkerEntrypoint (ping-worker.ts) */
      PING: {
        ping(): Promise<string>
        fetch(input: RequestInfo, init?: RequestInit): Promise<Response>
      }
      /** Service binding to this worker's own `TailStub` tail worker (ping-worker.ts) */
      TAIL: {
        count(): Promise<number>
        drain(): Promise<TailEventSummary[]>
        fetch(input: RequestInfo, init?: RequestInit): Promise<Response>
      }
      /** Service binding to the ai-tests `TestService` (ping-worker.ts) */
      AI_TESTS: Extract<TestServiceBinding, { open(): unknown }>
      /** A real KV namespace: a raw host binding the sandbox must never forward */
      KV: KVNamespace
      /** The SandboxHost Durable Object namespace (SQLite): owner of the sandbox facets */
      SANDBOX_HOST: DurableObjectNamespace
    }
  }
}

export {}
