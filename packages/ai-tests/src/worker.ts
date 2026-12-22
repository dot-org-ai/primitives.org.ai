/**
 * Test Worker - provides test utilities via RPC
 *
 * This worker can be deployed to Cloudflare Workers or run locally via Miniflare.
 * It exposes expect, should, assert, and a test runner via Workers RPC.
 *
 * Uses Cloudflare Workers RPC (WorkerEntrypoint, RpcTarget) for communication.
 */

import { WorkerEntrypoint, RpcTarget } from 'cloudflare:workers'
import type { Assertion } from './assertions.js'
import { expect, should, assert } from './assertions.js'
import type { TestRunner } from './runner.js'
import { createRunner } from './runner.js'

/**
 * Core test service - extends RpcTarget so it can be passed over RPC
 *
 * Contains all test functionality: assertions (expect, should, assert)
 * and test runner (describe, it, test, hooks)
 */
export class TestServiceCore extends RpcTarget {
  protected runner: TestRunner

  constructor() {
    super()
    this.runner = createRunner()
  }

  expect(value: unknown, message?: string): Assertion {
    return expect(value, message)
  }

  should(value: unknown): Assertion {
    return should(value)
  }

  get assert() {
    return assert
  }

  describe(name: string, fn: () => void | Promise<void>): void | Promise<void> {
    return this.runner.describe(name, fn)
  }

  it(name: string, fn: () => void | Promise<void>): void {
    this.runner.it(name, fn)
  }

  test(name: string, fn: () => void | Promise<void>): void {
    this.runner.test(name, fn)
  }

  skip(name: string, fn?: () => void | Promise<void>): void {
    this.runner.skip(name, fn)
  }

  only(name: string, fn: () => void | Promise<void>): void {
    this.runner.only(name, fn)
  }

  beforeEach(fn: () => void | Promise<void>): void {
    this.runner.beforeEach(fn)
  }

  afterEach(fn: () => void | Promise<void>): void {
    this.runner.afterEach(fn)
  }

  beforeAll(fn: () => void | Promise<void>): void {
    this.runner.beforeAll(fn)
  }

  afterAll(fn: () => void | Promise<void>): void {
    this.runner.afterAll(fn)
  }

  async run() {
    return this.runner.run()
  }

  reset(): void {
    this.runner.reset()
  }

  createRunner(): TestRunner {
    return createRunner()
  }
}

/**
 * Main test service exposed via RPC as WorkerEntrypoint
 *
 * Usage:
 *   const tests = await env.TEST.open()
 *   await tests.expect(1).to.equal(1)
 *   await tests.describe('suite', async () => {
 *     await tests.it('test', async () => { ... })
 *   })
 *   const results = await tests.run()
 */
export class TestService extends WorkerEntrypoint {
  /**
   * Get a test service instance - returns an RpcTarget that can be used directly
   * This avoids boilerplate delegation and allows using `test` method name
   */
  open(): TestServiceCore {
    return new TestServiceCore()
  }

  /**
   * Alias of {@link open} for code that holds a direct instance of this class.
   *
   * @deprecated Use `open()`. This works only on a direct instance: on a service
   * binding `connect` is the built-in method that opens a TCP socket, so the call
   * never reaches this class.
   */
  connect(): TestServiceCore {
    return this.open()
  }
}

// Export as default for WorkerEntrypoint pattern
export default TestService

// Export aliases
export { TestService as TestWorker }
