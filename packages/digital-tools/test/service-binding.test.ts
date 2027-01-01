/** Calls ToolService through a service binding, so every call crosses real Workers RPC. */
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { ToolService, ToolServiceCore } from '../src/worker.js'

// SELF is a service binding to this package's Worker. RPC makes every method async.
const binding = SELF as unknown as Pick<ToolService, 'open'>

describe('ToolService over a service binding', () => {
  it('open() returns the service', async () => {
    const service = (await binding.open()) as ToolServiceCore
    expect(await service.executeTool('data.json.parse', { text: '{"a":1}' })).toMatchObject({
      valid: true,
    })
  })

  it('accepts calls on open() before it resolves', async () => {
    expect(await binding.open().has('missing')).toBe(false)
  })
})
