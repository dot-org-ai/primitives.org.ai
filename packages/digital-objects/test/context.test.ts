import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import {
  createContext,
  digitalObjectsContext,
  extendContext,
  inspectContext,
  type ContextExtension,
  type ContextHandle,
} from '../src/context.js'
import { Noun } from '../src/noun.js'
import { MemoryNounProvider } from '../src/noun-proxy.js'
import { clearRegistry, getAllNouns } from '../src/noun-registry.js'
import { createRpcPromise } from '../src/rpc-promise.js'

describe('explicit context composition', () => {
  it('uses the supplied Noun unchanged, with its original scoped provider', async () => {
    const provider = new MemoryNounProvider()
    const create = vi.spyOn(provider, 'create')
    const Order = Noun('Order', { total: 'number' }, { provider })
    try {
      const extension = digitalObjectsContext({ Order })
      const $ = createContext(extension)
      expectTypeOf(extension.id).toEqualTypeOf<'digital-objects'>()
      expectTypeOf($.Order).toEqualTypeOf<typeof Order>()
      expect($.Order).toBe(Order)
      expect(getAllNouns().size).toBe(1)
      expect(create).not.toHaveBeenCalled()
      const order = await $.Order.create({ total: 2 })
      expect(await Order.get(order.$id)).toMatchObject({ total: 2 })
      expect(create).toHaveBeenCalledTimes(1)
      expect(inspectContext($)).toEqual([{ id: 'digital-objects', members: ['Order'], tag: false }])
    } finally {
      clearRegistry()
    }
  })

  it('snapshots member bindings and inspection data while keeping handle identity', async () => {
    const handle = { counter: 1 }
    const original = { id: 'store', members: { handle } }
    const base = createContext(original)
    original.id = 'changed'
    original.members.handle = { counter: -1 }
    const $ = extendContext(base, { id: 'ui', members: { render: (n: number) => String(n) } })
    expect($).not.toBe(base)
    expect(base.handle).toBe(handle)
    expect($.handle).toBe(handle)
    handle.counter++
    expect($.render($.handle.counter)).toBe('2')
    expect(Reflect.get(base, 'render')).toBeUndefined()
    expect(Reflect.get($, 'missing')).toBeUndefined()
    expect(await Promise.resolve($)).toBe($)
    expect(Object.isFrozen(base)).toBe(true)
    expect(Object.isFrozen($)).toBe(true)
    expect(Reflect.set($, 'handle', null)).toBe(false)
    const info = inspectContext($)
    expect(info).toEqual([
      { id: 'store', members: ['handle'], tag: false },
      { id: 'ui', members: ['render'], tag: false },
    ])
    expect(inspectContext(base)).toEqual(info.slice(0, 1))
    expect(Object.isFrozen(info)).toBe(true)
    for (const item of info) {
      expect(Object.isFrozen(item)).toBe(true)
      expect(Object.isFrozen(item.members)).toBe(true)
    }
    expectTypeOf(base).not.toHaveProperty('render')
    expect(() => {
      // @ts-expect-error members are fixed after composition
      $.handle = handle
    }).toThrow(TypeError)
  })

  it('forwards cooked and raw chunks, references and the exact tag result', async () => {
    const rpc = createRpcPromise(Promise.resolve(7))
    const tag = vi.fn((_strings: TemplateStringsArray, ..._values: unknown[]) => rpc)
    const extension = { id: 'prompts', members: {}, tag }
    const base = createContext(extension)
    extension.tag = vi.fn(() => createRpcPromise(Promise.resolve(-1)))
    const $ = extendContext(base, { id: 'data', members: { rpc } })
    expect(tag).not.toHaveBeenCalled()
    expect(inspectContext($)[0]).toEqual({ id: 'prompts', members: [], tag: true })
    const value = { amount: 12 }
    const invoke = () => $`a\n${value}b${$.rpc}c`
    const result = invoke()
    expectTypeOf(result).toEqualTypeOf<typeof rpc>()
    expect(result).toBe(rpc)
    expect(await result.pipe((n) => n + 1)).toBe(8)
    invoke()
    const [chunks, first, second] = tag.mock.calls[0]!
    expect(chunks).toBe(tag.mock.calls[1]![0])
    expect([...chunks]).toEqual(['a\n', 'b', 'c'])
    expect(chunks.raw).toEqual(['a\\n', 'b', 'c'])
    expect(first).toBe(value)
    expect(second).toBe(rpc)
  })

  it('allows a tag to be added later and preserves synchronous and async types', async () => {
    const base = createContext()
    const $ = extendContext(base, { id: 'sync', members: {}, tag: () => 3 })
    expectTypeOf($`hello`).toEqualTypeOf<number>()
    expect($`hello`).toBe(3)
    const pending = Promise.resolve('answer')
    const other = createContext({ id: 'other', members: {}, tag: () => pending })
    expectTypeOf(other`hello`).toEqualTypeOf<Promise<string>>()
    expect(other`hello`).toBe(pending)
    expect(await other`hello`).toBe('answer')
    // @ts-expect-error no tag is installed
    expect(() => base`hello`).toThrow(/no tag/i)
    // @ts-expect-error a string is not a tagged template
    expect(() => $('hello')).toThrow(/tagged template/i)
    expect(() => Reflect.apply($, null, [['hello']])).toThrow(/tagged template/i)
    expect(() => Reflect.apply($, null, [])).toThrow(/tagged template/i)
    const sparse = Object.freeze(
      Object.defineProperty(new Array(1), 'raw', { value: Object.freeze(['a']) })
    )
    expect(() => Reflect.apply($, null, [sparse])).toThrow(/tagged template/i)
  })

  it('selects the template signature of a dual-use function', () => {
    function prompt(chunks: TemplateStringsArray, ...values: unknown[]): number
    function prompt(text: string): string
    function prompt(input: TemplateStringsArray | string) {
      return typeof input === 'string' ? input : input.length
    }
    const $ = createContext({ id: 'prompts', members: { prompt }, tag: prompt })
    expectTypeOf($`a${1}b`).toEqualTypeOf<number>()
    expectTypeOf($.prompt('plain')).toEqualTypeOf<string>()
    expect($`a${1}b`).toBe(2)
    // @ts-expect-error only the named member accepts a plain string
    expect(() => $('plain')).toThrow(/tagged template/i)
  })

  it('retains methods and literal IDs only on the installed callable member', () => {
    const worker = Object.assign(
      (_strings: TemplateStringsArray, ...values: unknown[]) => values.length,
      { $id: 'reviewer' as const, approve: (count: number) => count > 0 }
    )
    const $ = createContext({ id: 'review', members: { worker }, tag: worker })
    expectTypeOf($.worker.$id).toEqualTypeOf<'reviewer'>()
    expectTypeOf($.worker.approve).toEqualTypeOf<(count: number) => boolean>()
    expectTypeOf($).not.toHaveProperty('approve')
    expectTypeOf($`review`).toEqualTypeOf<number>()
    expect($.worker).toBe(worker)
    expect($.worker.approve($`review ${1}`)).toBe(true)
  })

  it.each([
    'then',
    'catch',
    'finally',
    'toJSON',
    '__proto__',
    'constructor',
    'prototype',
    'name',
    'length',
    'arguments',
    'caller',
    'call',
    'bind',
    'apply',
    'toString',
    'valueOf',
    'hasOwnProperty',
  ])('rejects reserved member %s', (key) => {
    expect(() => createContext({ id: 'test', members: { [key]: true } })).toThrow(/reserved/i)
  })

  it('rejects conflicts during composition or extension without invoking handlers', () => {
    const tag = vi.fn()
    const first = { id: 'first', members: { item: 1 }, tag }
    const base = createContext(first)
    for (const conflict of [
      { id: 'first', members: {} },
      { id: 'another', members: { item: 2 } },
      { id: 'another', members: {}, tag },
    ]) {
      expect(() => createContext(first, conflict)).toThrow()
      expect(() => extendContext(base, conflict)).toThrow()
    }
    expect(tag).not.toHaveBeenCalled()
    expect(inspectContext(base)).toHaveLength(1)
    expect(base.item).toBe(1)
  })

  it('rejects invalid descriptors without evaluating getters', () => {
    const get = vi.fn()
    for (const invalid of [
      null,
      {},
      { id: '  ', members: {} },
      { id: 'a', members: null },
      { id: 'a', members: {}, tag: 1 },
      { id: 'a', members: { [Symbol('hidden')]: 1 } },
      { id: 'a', members: Object.create({ inherited: 1 }) },
      { id: 'a', members: Object.defineProperty({}, 'hidden', { value: 1 }) },
      { id: 'a', members: Object.defineProperty({}, 'value', { get, enumerable: true }) },
      Object.defineProperty({ id: 'a', members: {} }, 'tag', { get }),
    ]) {
      expect(() => createContext(invalid as ContextExtension)).toThrow(TypeError)
    }
    expect(get).not.toHaveBeenCalled()
  })

  it('requires a real context handle, including for an empty context', () => {
    const empty = createContext()
    const extended = extendContext(empty, { id: 'test', members: { value: 1 } })
    expectTypeOf(empty).toEqualTypeOf<ContextHandle>()
    expectTypeOf(extended).toMatchTypeOf<ContextHandle>()
    expect(Object.getOwnPropertySymbols(empty)).toEqual([])
    expect(inspectContext(empty)).toEqual([])
    // @ts-expect-error plain records do not carry the opaque context brand
    expect(() => inspectContext({})).toThrow(TypeError)
    // @ts-expect-error plain records do not carry the opaque context brand
    expect(() => extendContext({})).toThrow(TypeError)
    // @ts-expect-error undefined cannot silently create an unscoped context
    expect(() => extendContext(undefined)).toThrow(TypeError)
  })
})
