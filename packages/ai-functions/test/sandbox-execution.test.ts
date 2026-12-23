/**
 * Verification for routing ALL dynamic code execution through ai-evaluate's
 * V8-isolate sandbox (Cloudflare Dynamic Workers, Miniflare fallback in Node).
 *
 * Two distinct paths are exercised:
 *
 *  - Path A — `type: 'code'` is DETERMINISTIC. A `handler` is a direct call; an
 *    inline `code` body runs in the sandbox. NO model is ever consulted. We spy
 *    on the model entry points and assert zero calls, and assert identical
 *    output across repeated calls.
 *
 *  - Path B — `generateAndRunCode` is the NON-deterministic generate → run →
 *    test → return capability. The model AUTHORS the code; we mock that author
 *    step, but the run + test + return plumbing executes against the REAL
 *    Miniflare sandbox (no live Worker, no model).
 *
 * What is mocked: ONLY the model-author step in Path B (`generateObject` from
 * `./generate.js`). The sandbox itself (Miniflare) is real. Path A mocks
 * nothing — it only spies to prove the model is never touched.
 */

import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'

// Spy targets for Path A: prove no model is consulted on the deterministic path.
import * as generateModule from '../src/generate.js'
import { disposeSandbox } from '../src/sandbox.js'
import type * as generateModule from '../src/generate.js'

// Release the Miniflare host early. Optional (an idle host does not keep the
// process alive), but it exercises the passthrough.
afterAll(disposeSandbox)

describe('Path A — type:code is deterministic (no model, no network)', () => {
  let generateObjectSpy: ReturnType<typeof vi.spyOn>
  let generateTextSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    generateObjectSpy = vi.spyOn(generateModule, 'generateObject')
    generateTextSpy = vi.spyOn(generateModule, 'generateText')
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('handler functions are a direct call — deterministic, no model', async () => {
    const { defineFunction } = await import('../src/function-registry.js')
    const calculateTax = defineFunction<number, { amount: number; rate: number }>({
      type: 'code',
      name: 'calculateTax',
      args: { amount: 'Amount (number)', rate: 'Rate (number)' },
      handler: ({ amount, rate }) => amount * rate,
    })

    const a = await calculateTax.call({ amount: 100, rate: 0.2 })
    const b = await calculateTax.call({ amount: 100, rate: 0.2 })

    expect(a).toBe(20)
    expect(b).toBe(20) // identical across repeated calls
    expect(generateObjectSpy).not.toHaveBeenCalled()
    expect(generateTextSpy).not.toHaveBeenCalled()
  })

  it('inline code bodies run in the sandbox — deterministic, no model', async () => {
    const { defineFunction } = await import('../src/function-registry.js')
    const sum = defineFunction<number, { items: number[] }>({
      type: 'code',
      name: 'sum',
      args: { items: ['Numbers'] },
      language: 'typescript',
      code: 'return args.items.reduce((a, b) => a + b, 0)',
    })

    const a = await sum.call({ items: [1, 2, 3, 4] })
    const b = await sum.call({ items: [1, 2, 3, 4] })

    expect(a).toBe(10)
    expect(b).toBe(10) // identical across repeated calls — fully deterministic
    expect(generateObjectSpy).not.toHaveBeenCalled()
    expect(generateTextSpy).not.toHaveBeenCalled()
  })

  it('an inline code body that throws surfaces the sandbox error', async () => {
    const { defineFunction } = await import('../src/function-registry.js')
    // Use an explicit statement body (contains `return`) so the runtime throw
    // is reached rather than being mis-wrapped as a `return (expr)`.
    const boom = defineFunction<number, Record<string, never>>({
      type: 'code',
      name: 'boom',
      args: {},
      language: 'typescript',
      code: "if (true) { throw new Error('kaboom') }\nreturn 0",
    })

    await expect(boom.call({})).rejects.toThrow(/kaboom/)
    expect(generateObjectSpy).not.toHaveBeenCalled()
  })
}, 60000)

// Path B mocks ONLY the model-author step; the run+test runs in real Miniflare.
vi.mock('../src/generate.js', async (importOriginal) => {
  const actual = await importOriginal<typeof generateModule>()
  return { ...actual }
})

describe('Path B — generateAndRunCode: generate → run → test → return', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('runs MODEL-AUTHORED code in the real sandbox and returns the computed result', async () => {
    const gen = await import('../src/generate.js')

    // Mock ONLY the model-author step. Everything downstream (run, test,
    // return) executes against the REAL Miniflare sandbox.
    const authoredModule = `export function calculateTax(args) {\n  return args.amount * args.rate;\n}`
    const authoredTests = `describe('calculateTax', () => {\n  it('multiplies amount by rate', () => {\n    expect(calculateTax({ amount: 100, rate: 0.2 })).toBe(20);\n  });\n});`

    const spy = vi.spyOn(gen, 'generateObject').mockResolvedValue({
      object: { code: authoredModule, tests: authoredTests },
    } as Awaited<ReturnType<typeof gen.generateObject>>)

    const { generateAndRunCode } = await import('../src/function-registry.js')

    const result = await generateAndRunCode<number, { amount: number; rate: number }>(
      {
        name: 'calculateTax',
        description: 'Calculate tax owed',
        args: { amount: '(number)', rate: '(number)' },
        returnType: '(number)',
      },
      { amount: 100, rate: 0.2 }
    )

    // The model was consulted exactly once (the author step).
    expect(spy).toHaveBeenCalledTimes(1)

    // The RESULT was actually computed by running the authored code (not just
    // returned as source).
    expect(result.value).toBe(20)
    expect(result.code).toContain('function calculateTax')

    // Tests ran in the same sandbox and passed.
    expect(result.testResults).toBeDefined()
    expect(result.testResults!.failed).toBe(0)
    expect(result.testResults!.passed).toBeGreaterThanOrEqual(1)
  })

  it('surfaces a sandbox failure when authored code throws at runtime', async () => {
    const gen = await import('../src/generate.js')
    vi.spyOn(gen, 'generateObject').mockResolvedValue({
      object: { code: `export function bad(args) { throw new Error('runtime boom'); }` },
    } as Awaited<ReturnType<typeof gen.generateObject>>)

    const { generateAndRunCode } = await import('../src/function-registry.js')

    await expect(
      generateAndRunCode({ name: 'bad', args: { x: '(number)' }, includeTests: false }, { x: 1 })
    ).rejects.toThrow(/runtime boom/)
  })
}, 60000)

describe('the network of the code', () => {
  const reach = async (run: (body: string) => Promise<unknown>) => {
    let requests = 0
    const server = createServer((_, response) => {
      requests++
      response.end('reached')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo
    try {
      const value = await run(`return (await fetch('http://127.0.0.1:${port}/')).text()`).catch(
        (error: Error) => error.message
      )
      return { value, requests }
    } finally {
      server.close()
    }
  }
  const blocked = { value: expect.stringContaining('not permitted'), requests: 0 }

  it('follows `fetch` in a code function, also after it was stored', async () => {
    const { defineFunction } = await import('../src/function-registry.js')
    const { createDigitalObjectsRegistry } = await import('../src/digital-objects-registry.js')
    const { createMemoryProvider } = await import('digital-objects')
    const define = (code: string, options: object) =>
      defineFunction({ type: 'code', name: 'get', args: {}, code, ...options })
    expect(await reach((code) => define(code, {}).call({}))).toEqual({
      value: 'reached',
      requests: 1,
    })
    expect(await reach((code) => define(code, { fetch: false }).call({}))).toEqual(blocked)
    expect(await reach((code) => define(code, { fetch: ['example.com'] }).call({}))).toMatchObject({
      requests: 0,
    })

    const registry = await createDigitalObjectsRegistry({ provider: createMemoryProvider() })
    const stored = async (code: string) => {
      await registry.setAsync('get', define(code, { fetch: false }))
      const { definition } = (await registry.getAsync('get'))!
      return defineFunction(definition).call({})
    }
    expect(await reach(stored)).toEqual(blocked)
  })

  it('follows the newest definition, also after a restart', async () => {
    const { defineFunction } = await import('../src/function-registry.js')
    const { createDigitalObjectsRegistry } = await import('../src/digital-objects-registry.js')
    const { createMemoryProvider } = await import('digital-objects')
    const redefine = (first: object, second: object) => async (code: string) => {
      const provider = createMemoryProvider()
      const registry = await createDigitalObjectsRegistry({ provider })
      const define = (options: object) =>
        defineFunction({ type: 'code', name: 'get', args: {}, code, ...options })
      await registry.setAsync('get', define(first))
      await registry.setAsync('get', define(second))
      const here = await registry.get('get')!.call({})
      const restarted = await createDigitalObjectsRegistry({ provider })
      const { definition } = (await restarted.getAsync('get'))!
      expect(definition).toEqual(define(second).definition)
      return [here, await defineFunction(definition).call({})]
    }
    expect(await reach(redefine({ fetch: false }, {}))).toEqual({
      value: ['reached', 'reached'],
      requests: 2,
    })
    expect(await reach(redefine({}, { fetch: false }))).toEqual(blocked)
  })

  it('refuses to store or run a `fetch` that is not a boolean, null or a list of hosts', async () => {
    const { defineFunction } = await import('../src/function-registry.js')
    const { createDigitalObjectsRegistry } = await import('../src/digital-objects-registry.js')
    const { createMemoryProvider } = await import('digital-objects')
    const registry = await createDigitalObjectsRegistry({ provider: createMemoryProvider() })
    const error = 'fetch must be true, false, null or an array of host patterns'
    for (const value of [() => null, Symbol('no'), 'a.com', 'default', {}, ['']]) {
      const fetch = value as unknown as false
      const fn = defineFunction({ type: 'code', name: 'get', args: {}, code: 'return 1', fetch })
      await expect(fn.call({})).rejects.toThrow(error)
      await expect(registry.setAsync('get', fn)).rejects.toThrow(error)
      expect(() => registry.set('get', fn)).toThrow(error)
      expect(await registry.hasAsync('get')).toBe(false)
    }
  })

  it('follows `fetch` in define(name, args)', async () => {
    const gen = await import('../src/generate.js')
    const { define } = await import('../src/primitives.js')
    const { functions } = await import('../src/function-registry.js')
    const author = (code: string) =>
      vi.spyOn(gen, 'generateObject').mockResolvedValue({
        object: { type: 'code', description: 'Get it', returnType: 'The text', code },
      } as Awaited<ReturnType<typeof gen.generateObject>>)
    const run = (options?: { fetch?: false }) => async (code: string) => {
      functions.delete('getIt')
      author(code)
      return (await define('getIt', {}, options)).call({})
    }
    try {
      expect(await reach(run())).toEqual({ value: 'reached', requests: 1 })
      // Already defined without a limit: the old function must not pass for a limited one
      await expect(define('getIt', {}, { fetch: false })).rejects.toThrow(/already defined/)
      expect(await reach(run({ fetch: false }))).toEqual(blocked)
      expect(await define('getIt', {}, { fetch: null })).toBe(functions.get('getIt'))
      expect(await define('getIt', {})).toBe(functions.get('getIt'))

      functions.delete('getIt')
      author('return 1')
      const hosts = ['a.test', 'b.test']
      const defining = define('getIt', {}, { fetch: hosts })
      hosts.push('127.0.0.1')
      expect((await defining).definition).toMatchObject({ fetch: ['a.test', 'b.test'] })
      const again = define('getIt', {}, { fetch: ['b.test', 'a.test', 'b.test'] })
      expect(await again).toBe(await defining)
      await expect(define('getIt', {}, { fetch: ['a.test'] })).rejects.toThrow(/already defined/)
      const noOptions = null as unknown as undefined
      expect(await define('getIt', {}, noOptions)).toBe(await defining)

      const model = author('return 1')
      model.mockClear()
      const fetch = (() => null) as unknown as false
      await expect(define('other', {}, { fetch })).rejects.toThrow(/fetch must be true, false/)
      expect(model).not.toHaveBeenCalled()
    } finally {
      functions.delete('getIt')
    }
  })

  it('follows `fetch` in generateAndRunCode()', async () => {
    const gen = await import('../src/generate.js')
    const { generateAndRunCode } = await import('../src/function-registry.js')
    const run = (options: object) => (body: string) => {
      vi.spyOn(gen, 'generateObject').mockResolvedValue({
        object: { code: `export async function get() { ${body} }` },
      } as Awaited<ReturnType<typeof gen.generateObject>>)
      const definition = { name: 'get', args: {}, includeTests: false, ...options }
      return generateAndRunCode(definition).then(({ value }) => value)
    }
    expect(await reach(run({}))).toEqual({ value: 'reached', requests: 1 })
    expect(await reach(run({ fetch: false }))).toEqual(blocked)

    const model = vi.mocked(gen.generateObject)
    model.mockClear()
    const wrong = { name: 'get', args: {}, fetch: (() => null) as unknown as false }
    await expect(generateAndRunCode(wrong)).rejects.toThrow(/fetch must be true, false/)
    expect(model).not.toHaveBeenCalled()
  })

  it('does not lose an inherited `fetch`, or see a list that changes after the call', async () => {
    const { defineFunction } = await import('../src/function-registry.js')
    const { define } = await import('../src/primitives.js')
    const { createDigitalObjectsRegistry } = await import('../src/digital-objects-registry.js')
    const { createMemoryProvider } = await import('digital-objects')
    class Limited {
      get fetch() {
        return false as const
      }
    }
    const limited = (code: string) =>
      Object.assign(new Limited(), { type: 'code' as const, name: 'get', args: {}, code })
    const stored = async (code: string) => {
      const provider = createMemoryProvider()
      const registry = await createDigitalObjectsRegistry({ provider })
      await registry.setAsync('get', defineFunction(limited(code)))
      const restarted = await createDigitalObjectsRegistry({ provider })
      return defineFunction((await restarted.getAsync('get'))!.definition).call({})
    }
    expect(await reach((code) => defineFunction(limited(code)).call({}))).toEqual(blocked)
    expect(await reach((code) => define.code(limited(code)).call({}))).toEqual(blocked)
    expect(await reach(stored)).toEqual(blocked)

    const fetch = ['a.test']
    const called = await reach((code) => {
      const result = defineFunction({ type: 'code', name: 'get', args: {}, code, fetch }).call({})
      fetch.push('127.0.0.1')
      return result
    })
    expect(called).toEqual({ value: expect.stringContaining('not in allowlist'), requests: 0 })

    const provider = createMemoryProvider()
    const registry = await createDigitalObjectsRegistry({ provider })
    const list = Object.assign(['a.test'], {
      toJSON: () => undefined,
      [Symbol.iterator]: () => ['127.0.0.1'].values(),
    })
    const storing = registry.setAsync(
      'get',
      defineFunction({ type: 'code', name: 'get', args: {}, code: 'return 1', fetch: list })
    )
    list.push('127.0.0.1')
    const { data } = await storing
    expect(JSON.parse(JSON.stringify(data))).toMatchObject({ fetch: ['a.test'] })
  })
}, 60000)
