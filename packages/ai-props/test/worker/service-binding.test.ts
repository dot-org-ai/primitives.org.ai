/** Calls PropsService through a service binding, so every call crosses real Workers RPC. */
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { PropsService, PropsServiceCore } from '../../src/worker.js'

// SELF is a service binding to this package's Worker. RPC makes every method async.
const binding = SELF as unknown as Pick<PropsService, 'open'>

describe('PropsService over a service binding', () => {
  it('open() returns the service', async () => {
    const service = (await binding.open()) as PropsServiceCore
    expect(await service.validate({ title: 'A' }, { title: 'A title' })).toMatchObject({
      valid: true,
    })
  })

  it('accepts calls on open() before it resolves', async () => {
    expect(await binding.open().getCacheSize()).toBeTypeOf('number')
  })
})
