/** Calls DigitalWorkersService through a service binding, so every call crosses real Workers RPC. */
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { DigitalWorkersService, DigitalWorkersServiceCore } from '../src/worker.js'

// SELF is a service binding to this package's Worker. RPC makes every method async.
const binding = SELF as unknown as Pick<DigitalWorkersService, 'open'>

describe('DigitalWorkersService over a service binding', () => {
  it('open() returns the service', async () => {
    const service = (await binding.open()) as DigitalWorkersServiceCore
    const worker = await service.spawn({ name: 'bound' })
    expect(await service.getState(worker.id)).toBeDefined()
  })

  it('accepts calls on open() before it resolves', async () => {
    expect(await binding.open().list()).toBeInstanceOf(Array)
  })
})
