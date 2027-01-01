/** unrelate() on real SQLite Durable Objects, by method and by route. */
import { env, runInDurableObject } from 'cloudflare:test'
import { describe } from 'vitest'
import { NSClient } from '../src/ns-client.js'
import type { DigitalObjectsProvider } from '../src/types.js'
import { unrelatesExactly } from './unrelating.suite.js'

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    NS: DurableObjectNamespace
  }
}

const open = () => env.NS.get(env.NS.newUniqueId())

describe('the adapter over NS methods', () =>
  unrelatesExactly((work) =>
    runInDurableObject(open(), (ns) => work(ns as unknown as DigitalObjectsProvider))
  ))

describe('the adapter over NS routes', () =>
  unrelatesExactly((work) => {
    const stub = open()
    return work(
      new NSClient({
        baseUrl: 'https://ns.test',
        fetch: ((url: string, init?: RequestInit) => stub.fetch(url, init)) as typeof fetch,
      })
    )
  }))
