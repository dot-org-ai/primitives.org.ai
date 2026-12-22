/** Calls AgentService through a service binding, so every call crosses real Workers RPC. */
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { AgentService, AgentServiceCore } from '../src/worker.js'

// SELF is a service binding to this package's Worker. RPC makes every method async.
const binding = SELF as unknown as Pick<AgentService, 'open'>

describe('AgentService over a service binding', () => {
  it('open() returns the service', async () => {
    const service = (await binding.open()) as AgentServiceCore
    const agent = await service.create({ name: 'Bound agent' })
    expect(await service.get(agent.id)).toMatchObject({ name: 'Bound agent' })
  })

  it('accepts calls on open() before it resolves', async () => {
    expect(await binding.open().get('missing')).toBeNull()
  })
})
