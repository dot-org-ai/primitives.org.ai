import { describe, expect, expectTypeOf, it } from 'vitest'
import { createContext } from 'digital-objects/context'
import { functionsContext } from '../src/context-extension.js'
import { ai } from '../src/primitives.js'
import { type AIPromise, getRawPromise, isAIPromise } from '../src/ai-promise.js'

describe('functionsContext', () => {
  it('does not invoke or install a root tag for named functions', async () => {
    const named = { review: async (id: number) => ({ id }) }
    const extension = functionsContext(named)
    expect(extension).not.toHaveProperty('tag')
    const $ = createContext(extension)
    expect($.ai).toBe(named)
    await expect($.ai.review(42)).resolves.toEqual({ id: 42 })
    // @ts-expect-error A namespace did not select a root tag.
    expect(() => $`test`).toThrow(/no tag/)
  })

  it('retains the selected tag, raw chunks, values and the returned promise', () => {
    const shipment = Object.freeze({ id: 'order-12' })
    const result = Promise.resolve(shipment)
    const tag = (strings: TemplateStringsArray, ...values: unknown[]) => {
      expect(strings.raw).toEqual(['ship\\n', ''])
      expect(values[0]).toBe(shipment)
      return result
    }
    const $ = createContext(functionsContext(tag, { root: true }))
    expect($.ai).toBe(tag)
    const pending = $`ship\n${shipment}`
    expectTypeOf(pending).toEqualTypeOf<typeof result>()
    expect(pending).toBe(result)
  })

  it('preserves the existing lazy ai tag without invoking a model', () => {
    const $ = createContext(functionsContext(ai, { root: true }))
    const pending = $`Review ${'order'}`
    expectTypeOf(pending).toEqualTypeOf<AIPromise<unknown>>()
    expect(isAIPromise(pending)).toBe(true)
    expect(getRawPromise(pending).prompt).toBe('Review order')
    expect(getRawPromise($.ai('Check again')).prompt).toBe('Check again')
  })
})
