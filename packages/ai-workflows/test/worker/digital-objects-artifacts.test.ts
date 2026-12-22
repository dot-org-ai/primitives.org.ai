/** Artifacts of the digital-objects adapter, over HTTP on a real NS Durable Object. */
import { env } from 'cloudflare:test'
import { describe } from 'vitest'
import { NSClient } from 'digital-objects'
import { createDigitalObjectsAdapter } from '../../src/digital-objects-adapter.js'
import { storesAgain } from '../stores-again.suite.js'

const { NS } = env as unknown as { NS: DurableObjectNamespace }

describe('createDigitalObjectsAdapter on NS, storing an artifact key again', () => {
  storesAgain(() => {
    const stub = NS.get(NS.newUniqueId())
    const fetch = ((url: string, init?: RequestInit) => stub.fetch(url, init)) as never
    return new NSClient({ baseUrl: 'https://ns.test', fetch })
  }, createDigitalObjectsAdapter)
})
