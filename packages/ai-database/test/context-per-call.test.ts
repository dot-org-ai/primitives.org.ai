import { describe, expect, it } from 'vitest'
import { getCurrentContext, setDefaultContext, withContext } from '../src/index.js'
import { keepsOverlappingCallsApart } from './context-per-call.js'

describe('withContext() in Node', () => {
  keepsOverlappingCallsApart()

  // Last, because a default cannot be taken back
  it('leaves the context of a running call as it is when a default is set', async () => {
    const seen = await withContext({ actor: 'a' }, async () => {
      setDefaultContext({ actor: 'default', concurrencyKey: 'key' })
      return getCurrentContext()
    })
    expect(seen).toEqual({ priority: 'standard', actor: 'a' })
    expect(getCurrentContext()).toEqual({
      priority: 'standard',
      actor: 'default',
      concurrencyKey: 'key',
    })
    expect(await withContext({ actor: 'b' }, async () => getCurrentContext())).toEqual({
      priority: 'standard',
      actor: 'b',
      concurrencyKey: 'key',
    })
  })
})
