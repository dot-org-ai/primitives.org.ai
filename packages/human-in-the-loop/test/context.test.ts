import { expect, expectTypeOf, it, vi } from 'vitest'
import { humanContext } from '../src/context.js'

it('routes to the bound reviewer and propagates a rejection without retry or fallback', async () => {
  const review = vi.fn(async (_caseId: string) => {
    throw new Error('Review closed')
  })
  const $ = humanContext('reviewer', review).members
  expectTypeOf($.human.$id).toEqualTypeOf<'reviewer'>()
  expectTypeOf($.human).parameters.toEqualTypeOf<[string]>()
  expect($.human.$id).toBe('reviewer')
  expect(review).not.toHaveBeenCalled()
  await expect($.human('case-1')).rejects.toThrow('Review closed')
  expect(review).toHaveBeenCalledWith('case-1')
  expect(review).toHaveBeenCalledTimes(1)
})

it('accepts both call signatures of ai-functions.write', () => {
  const write: typeof import('ai-functions').write = () => {
    throw new Error('local only')
  }
  const $ = humanContext('team', write).members
  expectTypeOf($.human).toMatchTypeOf<typeof write>()
  expect(() => $.human`Review ${7}`).toThrow('local only')
  expect(() => $.human('Review', { maxTokens: 10 })).toThrow('local only')
})
