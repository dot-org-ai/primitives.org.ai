/** Runs sandboxed tests on the ai-tests service, reached through a real service binding. */
/// <reference types="@cloudflare/vitest-pool-workers/types" />
import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { evaluate } from '../../src/evaluate.js'

describe('evaluate with an ai-tests service binding', () => {
  it('runs the tests on the bound service', async () => {
    const result = await evaluate(
      {
        module: 'exports.add = (a, b) => a + b',
        tests: `
          it('adds', async () => { await expect(add(1, 2)).to.equal(3) })
          it('reports a failure', async () => { await expect(add(1, 2)).to.equal(4) })
        `,
      },
      { loader: env.loader, test: env.AI_TESTS }
    )
    expect(result.error).toBeUndefined()
    expect(result.testResults).toMatchObject({
      total: 2,
      passed: 1,
      failed: 1,
      tests: [{ name: 'adds' }, { name: 'reports a failure' }],
    })
  })

  it('keeps suites, hooks and assertions that the tests do not await', async () => {
    const result = await evaluate(
      {
        tests: `
          const calls = []
          describe('outer', () => {
            beforeEach(() => { calls.push('hook') })
            describe('inner', () => {
              it('fails on a method', () => { expect(1).to.equal(2) })
              it('fails on a property', () => { expect(1).to.be.true })
              it('fails on assert', () => { assert.equal(1, 2) })
            })
            it('passes', () => { expect(1).to.be.a('number').and.to.equal(1) })
          })
          it('runs no hook of another suite', () => { expect(calls).to.have.lengthOf(4) })
          it.skip('is skipped', () => {})
        `,
      },
      { loader: env.loader, test: env.AI_TESTS }
    )
    expect(result.testResults?.tests).toMatchObject([
      { name: 'outer > inner > fails on a method', passed: false },
      { name: 'outer > inner > fails on a property', passed: false },
      { name: 'outer > inner > fails on assert', passed: false },
      { name: 'outer > passes', passed: true },
      { name: 'runs no hook of another suite', passed: true },
      { name: 'is skipped', skipped: true },
    ])
    expect(result.success).toBe(false)
  })
})
