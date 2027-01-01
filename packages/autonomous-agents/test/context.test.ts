import { expect, expectTypeOf, it, vi } from 'vitest'
import { agentContext } from '../src/context.js'

it('preserves template parts and substitutions and exposes only assigned methods', () => {
  const tag = (parts: TemplateStringsArray, ...values: unknown[]) => ({ parts, values })
  const draftNotice = vi.fn((id: number) => ({ id }))
  const $ = agentContext('writer', tag, { draftNotice }).members
  const ticket = { id: 7 }
  const result = $.agent`Review\n${ticket}`
  expectTypeOf($.agent.$id).toEqualTypeOf<'writer'>()
  expectTypeOf(result.parts).toEqualTypeOf<TemplateStringsArray>()
  expectTypeOf($.agent.draftNotice).parameters.toEqualTypeOf<[number]>()
  expect(result.parts.raw).toEqual(['Review\\n', ''])
  expect(result.values[0]).toBe(ticket)
  expect($.agent.$id).toBe('writer')
  expect($.agent).not.toHaveProperty('send')
  expect(draftNotice).not.toHaveBeenCalled()
  expect($.agent.draftNotice(7)).toEqual({ id: 7 })
})

it('accepts both call signatures of ai-functions.write', () => {
  const write: typeof import('ai-functions').write = () => {
    throw new Error('local only')
  }
  const $ = agentContext('team', write).members
  expectTypeOf($.agent).toMatchTypeOf<typeof write>()
  expect(() => $.agent`Review ${7}`).toThrow('local only')
  expect(() => $.agent('Review', { maxTokens: 10 })).toThrow('local only')
})
