import { expect, expectTypeOf, it, vi } from 'vitest'
import { businessContext } from '../src/context.js'
import { $ as legacy } from '../src/dollar.js'

it('isolates nested business data even when two contexts start from the same input', () => {
  const initial = { business: { name: 'A', metadata: { currency: 'EUR' } } }
  const original = structuredClone(legacy.context)
  const first = businessContext(initial).members.business
  const second = businessContext(initial).members.business
  first.context.business!.metadata!['currency'] = 'JPY'
  expect(first.format(10)).toBe(first.format(10, 'JPY'))
  expect(second.format(10)).toBe(second.format(10, 'EUR'))
  expect(initial.business.metadata.currency).toBe('EUR')
  expect(typeof second).toBe('object')
  expect(legacy.context).toEqual(original)
})

it('only resolves another business on explicit invocation', () => {
  const resolve = vi.fn((key: string) => ({ key }))
  const $ = businessContext({}, resolve).members
  expect($.business.percent(2, 4)).toBe(50)
  expect(resolve).not.toHaveBeenCalled()
  const result = $.business('example.test')
  expectTypeOf(result).toEqualTypeOf<{ key: string }>()
  expect(result.key).toBe('example.test')
  expect(resolve).toHaveBeenCalledTimes(1)
})
