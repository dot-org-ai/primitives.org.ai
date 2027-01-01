/** Calls HumanReviewWorker through a service binding, so every call crosses real Workers RPC. */
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { HumanReviewWorker, HumanReviewServiceCore } from '../src/worker.js'

// SELF is a service binding to this package's Worker. RPC makes every method async.
const binding = SELF as unknown as Pick<HumanReviewWorker, 'open'>

describe('HumanReviewWorker over a service binding', () => {
  it('open() returns the service', async () => {
    const service = (await binding.open()) as HumanReviewServiceCore
    const request = await service.requestReview({
      type: 'approval',
      title: 'Bound',
      description: 'Test',
      content: {},
    })
    expect(await service.getRequest(request.id)).toMatchObject({ title: 'Bound' })
  })

  it('accepts calls on open() before it resolves', async () => {
    expect(await binding.open().getRequest('missing')).toBeNull()
  })
})
