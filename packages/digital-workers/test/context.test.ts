import { expect, expectTypeOf, it, vi } from 'vitest'
import { workerContext } from '../src/context.js'

it('keeps assignments independent even when they use the same operation', () => {
  const invoke = vi.fn((question: string) => question)
  const first = workerContext('one', invoke).members.worker
  const second = workerContext('two', invoke).members.worker
  expect(first.$id).toBe('one')
  expect(second.$id).toBe('two')
  expect(Object.isFrozen(first)).toBe(true)
  expect(invoke).not.toHaveProperty('$id')
  expect(invoke).not.toHaveBeenCalled()
  expect(first('Ready?')).toBe('Ready?')
  expect(invoke).toHaveBeenCalledTimes(1)
})

it('rejects invalid IDs and conflicting methods without invoking code', () => {
  const invoke = vi.fn()
  expect(() => workerContext(' ', invoke)).toThrow(/worker ID/)
  for (const name of ['$id', 'then', 'bind', 'prototype', '__proto__', 'toJSON']) {
    expect(() => workerContext('one', invoke, { [name]: invoke })).toThrow(/reserved/)
  }
  const methods = Object.defineProperty({}, 'ask', { get: invoke, enumerable: true })
  expect(() => workerContext('one', invoke, methods)).toThrow(/reserved/)
  expect(invoke).not.toHaveBeenCalled()
})

it('accepts both call signatures of ai-functions.write', () => {
  const write: typeof import('ai-functions').write = () => {
    throw new Error('local only')
  }
  const $ = workerContext('team', write).members
  expectTypeOf($.worker).toMatchTypeOf<typeof write>()
  expect(() => $.worker`Review ${7}`).toThrow('local only')
  expect(() => $.worker('Review', { maxTokens: 10 })).toThrow('local only')
})

it('keeps both calls of a decorated function without exposing private properties', () => {
  function invoke(id: number): number
  function invoke(id: string): string
  function invoke(id: number | string) {
    return id
  }
  const operation = Object.assign(invoke, { hidden: () => 'private' })
  const { worker } = workerContext('one', operation).members
  expectTypeOf(worker(7)).toEqualTypeOf<number>()
  expectTypeOf(worker('7')).toEqualTypeOf<string>()
  expectTypeOf(worker).not.toHaveProperty('hidden')
  expect(worker).not.toHaveProperty('hidden')
})
