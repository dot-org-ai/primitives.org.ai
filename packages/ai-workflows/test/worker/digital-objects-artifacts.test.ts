/** Artifacts of the digital-objects adapter, on a real NS over HTTP and on the service over RPC. */
import { env } from 'cloudflare:test'
import { describe } from 'vitest'
import { NSClient, type DigitalObjectsProvider } from 'digital-objects'
import type { DigitalObjectsWorker } from 'digital-objects/worker'
import { createDigitalObjectsAdapter } from '../../src/digital-objects-adapter.js'
import { storesAgain } from '../stores-again.suite.js'

const { NS, OBJECTS } = env as unknown as {
  NS: DurableObjectNamespace
  OBJECTS: Pick<DigitalObjectsWorker, 'open'>
}

describe('createDigitalObjectsAdapter on NS, storing an artifact key again', () => {
  storesAgain(() => {
    const stub = NS.get(NS.newUniqueId())
    const fetch = ((url: string, init?: RequestInit) => stub.fetch(url, init)) as never
    return new NSClient({ baseUrl: 'https://ns.test', fetch })
  }, createDigitalObjectsAdapter)
})

describe('createDigitalObjectsAdapter on DigitalObjectsWorker, storing an artifact key again', () => {
  storesAgain(
    () => OBJECTS.open() as unknown as DigitalObjectsProvider,
    // The service has no getNoun() or getVerb(), which autoDefine calls
    (provider, options) => createDigitalObjectsAdapter(provider, { ...options, autoDefine: false })
  )
})
