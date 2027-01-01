/** Calls ProductService through a service binding, so every call crosses real Workers RPC. */
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { ProductService, ProductServiceCore } from '../src/worker.js'

// SELF is a service binding to this package's Worker. RPC makes every method async.
const binding = SELF as unknown as Pick<ProductService, 'open'>

describe('ProductService over a service binding', () => {
  it('open() returns the service', async () => {
    const service = (await binding.open()) as ProductServiceCore
    const product = await service.create({ name: 'Bound', description: 'Test', version: '1.0.0' })
    expect(await service.get(product.id)).toMatchObject({ name: 'Bound' })
  })

  it('accepts calls on open() before it resolves', async () => {
    expect(await binding.open().get('missing')).toBeNull()
  })
})
