/** Calls TestService through a service binding, so every call crosses real Workers RPC. */
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { TestService, TestServiceCore } from '../src/worker.js'

// SELF is a service binding to this package's Worker. RPC makes every method async.
const binding = SELF as unknown as Pick<TestService, 'open'>

describe('TestService over a service binding', () => {
  it('open() returns a service that runs suites, hooks and tests from the caller', async () => {
    const tests = (await binding.open()) as TestServiceCore
    const calls: string[] = []

    await tests.describe('suite', async () => {
      await tests.beforeEach(() => void calls.push('hook'))
      await tests.it('passes', () => void calls.push('inner'))
      await tests.it('fails', () => {
        throw new Error('expected failure')
      })
    })
    await tests.it('is outside the suite', () => void calls.push('outer'))

    const results = await tests.run()
    expect(results).toMatchObject({ total: 3, passed: 2, failed: 1 })
    expect(results.tests).toMatchObject([
      { name: 'suite > passes', passed: true },
      { name: 'suite > fails', error: 'expected failure' },
      { name: 'is outside the suite', passed: true },
    ])
    expect(calls).toEqual(['hook', 'inner', 'hook', 'outer'])
  })

  it('accepts calls on open() before it resolves', async () => {
    expect(await binding.open().run()).toMatchObject({ total: 0 })
  })

  it('checks assertions', async () => {
    const tests = (await binding.open()) as TestServiceCore
    await tests.expect(1).to.equal(1)
    await expect(Promise.resolve(tests.expect(1).to.equal(2))).rejects.toThrow(
      /expected 1 to equal 2/
    )
  })
})
