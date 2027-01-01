import { env, runInDurableObject } from 'cloudflare:test'
import { describe } from 'vitest'
import { NSClient } from '../src/ns-client.js'
import type { NS } from '../src/ns-exports.js'
import { selectsRecords } from './selecting.suite.js'

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    NS: DurableObjectNamespace
  }
}

const open = () => env.NS.get(env.NS.newUniqueId())

describe('NS', () =>
  selectsRecords((work) => runInDurableObject(open(), (ns) => work(ns as unknown as NS))))

describe('NSClient', () =>
  selectsRecords((work) => {
    const stub = open()
    const fetch = ((url: string, init?: RequestInit) => stub.fetch(url, init)) as typeof fetch
    return work(new NSClient({ baseUrl: 'https://ns.test', fetch }))
  }))
