import { expect, it } from 'vitest'
import { createBatch, deferToBatch, type DeferredOptions } from '../src/batch-queue.js'

it('gives an item the customId of DeferredOptions', () => {
  const batch = createBatch()
  const options: DeferredOptions = { batch, customId: 'post-1' }
  expect(deferToBatch(batch, 'a post', undefined, options).id).toBe('post-1')
  expect(deferToBatch(batch, 'a post', undefined, { customId: undefined } as object).id).toBe(
    'item_1'
  )
})
