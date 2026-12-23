/**
 * DurableStep Wrapper Tests (RED Phase)
 *
 * Tests for DurableStep - a wrapper around Cloudflare Workflows step semantics
 * that provides durable execution, retries, sleep, and step metadata.
 *
 * These tests define the expected behavior for DurableStep before implementation.
 * All tests SHOULD FAIL because DurableStep integration with real Cloudflare
 * Workflows is not yet implemented.
 *
 * Uses @cloudflare/vitest-pool-workers - NO MOCKS.
 * Tests run against real Cloudflare Workflows bindings.
 *
 * Bead: aip-p3m5
 *
 * @packageDocumentation
 */

import { describe, it, expect } from 'vitest'
import { env } from 'cloudflare:test'

// ============================================================================
// These imports will FAIL because the Cloudflare Workflows integration is not
// yet implemented in DurableStep. This is the RED phase of TDD.
// ============================================================================
import { DurableStep, type StepMetadata, type StepConfig } from '../../src/worker/durable-step.js'

// Import the TestWorkflow that should be defined in worker.ts
// This will FAIL because TestWorkflow doesn't exist yet

// ============================================================================
// Type Definitions for Test Environment
// ============================================================================

// ============================================================================
// Helper Functions
// ============================================================================

/** What the runtime says of a step that took too long, and of no other failure */
const TIMED_OUT = /WorkflowTimeoutError/

/**
 * Get a workflow instance from the binding.
 * This creates a new workflow instance for testing.
 *
 * Note: env.WORKFLOW.create() returns a WorkflowInstance directly.
 * The `id` option sets the instance ID for later retrieval via get().
 */
async function getWorkflowInstance(name?: string): Promise<WorkflowInstance> {
  // Create returns the WorkflowInstance directly
  const instance = await env.WORKFLOW.create({
    id: name ?? crypto.randomUUID(),
  })
  return instance
}

/**
 * Run a workflow and wait for it to complete.
 */
async function runWorkflow<T>(instance: WorkflowInstance, _params?: unknown): Promise<T> {
  const status = await instance.status()
  if (status.status === 'queued' || status.status === 'running') {
    // Wait for completion
    let current = status
    while (current.status !== 'complete' && current.status !== 'errored') {
      await new Promise((resolve) => setTimeout(resolve, 100))
      current = await instance.status()
    }
    if (current.status === 'errored') {
      // Miniflare does not say why a workflow failed, so the fixture stores it
      const { CASCADE_FAILURES } = env as unknown as { CASCADE_FAILURES: KVNamespace }
      const failure = await CASCADE_FAILURES.get<{ message: string }>(instance.id, 'json')
      throw new Error(failure?.message ?? 'The workflow failed without a reason')
    }
    return current.output as T
  }
  return status.output as T
}

// ============================================================================
// 1. DurableStep: Core Construction
// ============================================================================

describe('DurableStep', () => {
  describe('construction', () => {
    it('creates a DurableStep with a name and function', () => {
      const step = new DurableStep('fetch-data', async (_input: { url: string }) => {
        return { status: 200 }
      })

      expect(step).toBeInstanceOf(DurableStep)
      expect(step.name).toBe('fetch-data')
    })

    it('creates a DurableStep with a name, config, and function', () => {
      const step = new DurableStep(
        'process-payment',
        {
          retries: { limit: 3, delay: '1 second', backoff: 'exponential' },
          timeout: '30 seconds',
        },
        async (_input: { amount: number }) => {
          return { success: true }
        }
      )

      expect(step).toBeInstanceOf(DurableStep)
      expect(step.name).toBe('process-payment')
      expect(step.config).toBeDefined()
      expect(step.config?.retries?.limit).toBe(3)
      expect(step.config?.timeout).toBe('30 seconds')
    })

    it('preserves the function reference', () => {
      const fn = async (_input: { id: string }) => ({ found: true })
      const step = new DurableStep('lookup', fn)

      expect(step.fn).toBe(fn)
    })
  })

  // ============================================================================
  // 2. DurableStep.run() with Real Workflows Binding
  // ============================================================================

  describe('run() with real Workflows binding', () => {
    it('executes the wrapped function with input via real workflow step', async () => {
      // This test requires the TestWorkflow to be properly configured
      // and the DurableStep to integrate with real Workflows step.do()
      const instance = await getWorkflowInstance('exec-test-1')

      // The workflow should execute a DurableStep internally
      const result = await runWorkflow<{ value: number }>(instance)

      expect(result).toBeDefined()
      expect(result.value).toBe(42)
    })

    it('gives its name and its settings to step.do()', async () => {
      const instance = await getWorkflowInstance('step-calls-test-1')

      // Workflows does not understand '10ms' in every version, so it gets a number
      const config = (backoff: string) => ({
        retries: { limit: 3, delay: 10, backoff },
        timeout: '30 seconds',
      })
      expect(await runWorkflow(instance)).toEqual([
        { name: 'plain' },
        { name: 'constant', config: config('constant') },
        { name: 'linear', config: config('linear') },
        { name: 'exponential', config: config('exponential') },
      ])
    })

    it('returns the result from the wrapped function', async () => {
      const instance = await getWorkflowInstance('result-test-1')

      const result = await runWorkflow<{ sum: number; product: number }>(instance)

      expect(result).toEqual({ sum: 10, product: 21 })
    })

    it('propagates errors from the wrapped function', async () => {
      const instance = await getWorkflowInstance('error-test-1')

      await expect(runWorkflow(instance)).rejects.toThrow('Step execution failed')
    })

    it('supports generic input and output types', async () => {
      interface OrderResult {
        confirmed: boolean
        total: number
      }

      const instance = await getWorkflowInstance('typed-test-1')

      const result = await runWorkflow<OrderResult>(instance)

      expect(result.confirmed).toBe(true)
      expect(result.total).toBe(20)
    })

    it('supports void input', async () => {
      const instance = await getWorkflowInstance('void-input-test-1')

      const result = await runWorkflow<string>(instance)

      expect(result).toBe('hello')
    })
  })

  // ============================================================================
  // 3. DurableStep with StepContext
  // ============================================================================

  describe('run() with StepContext', () => {
    it('provides a StepContext to the function when requested', async () => {
      const instance = await getWorkflowInstance('ctx-test-1')

      const result = await runWorkflow<{ hasContext: boolean }>(instance)

      expect(result.hasContext).toBe(true)
    })

    it('StepContext provides step metadata', async () => {
      const instance = await getWorkflowInstance('metadata-test-1')

      const result = await runWorkflow<StepMetadata>(instance)

      expect(result).toEqual({ id: 'meta-step', attempt: 1, retries: 5 })
    })
  })
})

/**
 * The time is 2 seconds ahead. On a busy machine, workerd ends the wait too early by the time that it was
 * busy when it set the timer. This only tells a wait from none and from half of it.
 */
function expectUntil(late: Record<string, number>): void {
  expect(Object.keys(late)).toEqual(['date', 'timestamp'])
  for (const [name, ms] of Object.entries(late)) expect(ms, name).toBeGreaterThan(-900)
}

// ============================================================================
// 4. StepContext: step.do() for side effects
// ============================================================================

describe('StepContext', () => {
  describe('do()', () => {
    it('executes a named side effect durably via real Workflows', async () => {
      const instance = await getWorkflowInstance('side-effect-test-1')

      const result = await runWorkflow<{ sent: boolean }>(instance)

      expect(result).toEqual({ sent: true })
    })

    it('executes do() with config for retries', async () => {
      const instance = await getWorkflowInstance('retry-config-test-1')

      const result = await runWorkflow<{ data: string }>(instance)

      expect(result).toEqual({ data: 'response' })
    })

    it('propagates errors from do() side effects', async () => {
      const instance = await getWorkflowInstance('side-effect-error-test-1')

      await expect(runWorkflow(instance)).rejects.toThrow('Side effect failed')
    })

    it('supports multiple sequential do() calls', async () => {
      const instance = await getWorkflowInstance('sequential-test-1')

      const result = await runWorkflow<string[]>(instance)

      expect(result).toEqual(['step-1', 'step-2', 'step-3'])
    })
  })

  // ============================================================================
  // 5. StepContext: sleep() and sleepUntil()
  // ============================================================================

  describe('sleep()', () => {
    it('waits for a text, a number, a Date and a timestamp', async () => {
      const instance = await getWorkflowInstance('sleep-test-1')

      type Times = { text: number; number: number; until: Record<string, number> }
      const { text, number, until } = await runWorkflow<Times>(instance)

      expect(text).toBeGreaterThan(950)
      expect(number).toBeGreaterThan(450)
      expectUntil(until)
    })
  })

  describe('short durations', () => {
    it('waits as long as a short form says', async () => {
      const instance = await getWorkflowInstance('short-durations-test-1')

      type Measured = Record<string, { outcome: string; ms: number }>
      const { until, ...result } = await runWorkflow<Measured & { until: Record<string, number> }>(
        instance
      )

      const outcomes = Object.entries(result).map(([name, { outcome }]) => [name, outcome])
      expect(Object.fromEntries(outcomes)).toEqual({
        sleep: 'done',
        sleepLong: 'done',
        event: 'WaitForEventTimeoutError',
        noTime: 'WaitForEventTimeoutError',
        zero: 'WaitForEventTimeoutError',
        inStep: 'done',
      })
      // The clock and the timers of workerd can be some ms apart
      for (const name of ['sleep', 'event', 'inStep'])
        expect(result[name]!.ms, name).toBeGreaterThan(450)
      expect(result['sleepLong']!.ms).toBeGreaterThan(950)
      expectUntil(until)
    })
  })

  // ============================================================================
  // 6. StepContext: Metadata
  // ============================================================================

  describe('metadata', () => {
    it('exposes the step id', async () => {
      const instance = await getWorkflowInstance('step-id-test-1')

      const result = await runWorkflow<{ stepId: string }>(instance)

      expect(result.stepId).toBe('named-step')
    })

    it('exposes the current attempt number', async () => {
      const instance = await getWorkflowInstance('attempt-test-1')

      const result = await runWorkflow<{ attempt: number }>(instance)

      expect(result.attempt).toBe(1)
    })

    it('exposes the configured retries limit', async () => {
      const instance = await getWorkflowInstance('retries-limit-test-1')

      const result = await runWorkflow<{ retriesLimit: number }>(instance)

      expect(result.retriesLimit).toBe(5)
    })

    it('exposes the 5 retries of Workflows when no retry config provided', async () => {
      const instance = await getWorkflowInstance('no-retries-test-1')

      const result = await runWorkflow<{ retriesLimit: number }>(instance)

      expect(result.retriesLimit).toBe(5)
    })

    it('numbers the calls of a step, which are as many as its metadata says', async () => {
      const instance = await getWorkflowInstance('default-retries-test-1')

      expect(await runWorkflow(instance)).toEqual({ attempts: [1, 2, 3, 4, 5, 6], retries: 5 })
    })

    it('retries with every form of a delay, through each way to run a step', async () => {
      const instance = await getWorkflowInstance('retry-delays-test-1')

      const all = (calls: number) => ({
        ...{ adapter: calls, durableStep: calls, nested: calls, executor: calls },
        messages: ['Not today'],
      })
      expect(await runWorkflow(instance)).toEqual({
        zero: all(2),
        'zero-text': all(2),
        short: all(2),
        long: all(2),
        once: all(1),
      })
    })
  })

  // ============================================================================
  // 7. Error Handling and Retries
  // ============================================================================

  describe('error handling', () => {
    it('calls a failing step again until it succeeds', async () => {
      const instance = await getWorkflowInstance('retry-behavior-test-1')

      expect(await runWorkflow(instance)).toEqual({ value: 'done', attempts: [1, 2, 3] })
    })

    it('respects timeout configuration', async () => {
      const instance = await getWorkflowInstance('timeout-test-1')

      await expect(runWorkflow(instance)).rejects.toThrow(TIMED_OUT)
    })

    it('throws at once if the retry limit is 0', async () => {
      const instance = await getWorkflowInstance('no-retry-error-test-1')

      await expect(runWorkflow(instance)).rejects.toThrow('Immediate failure')
    })
  })

  // ============================================================================
  // 8. Composability: DurableStep chains
  // ============================================================================

  describe('composability', () => {
    it('multiple DurableSteps can be run sequentially in a workflow', async () => {
      const instance = await getWorkflowInstance('sequential-steps-test-1')

      const result = await runWorkflow<{
        fetchData: string
        processed: boolean
      }>(instance)

      expect(result.fetchData).toBe('response from https://api.example.com')
      expect(result.processed).toBe(true)
    })

    it('DurableStep can be used as a factory function', async () => {
      const instance = await getWorkflowInstance('factory-test-1')

      const result = await runWorkflow<{
        usersEndpoint: string
        ordersEndpoint: string
      }>(instance)

      expect(result.usersEndpoint).toBe('api-users')
      expect(result.ordersEndpoint).toBe('api-orders')
    })

    it('runs steps at the same time', async () => {
      const instance = await getWorkflowInstance('parallel-test-1')

      expect(await runWorkflow(instance)).toEqual(['a', 'b', 'c'])
    })
  })
})

// ============================================================================
// 9. Order of Steps
// ============================================================================

describe('DurableStep: Order', () => {
  it('runs its steps in order', async () => {
    const instance = await getWorkflowInstance('history-test-1')

    const { history } = await runWorkflow<{ history: Array<{ step: string }> }>(instance)

    expect(history.map(({ step }) => step)).toEqual(['step-1', 'step-2'])
  })
})

// ============================================================================
// 10. Timeout Handling
// ============================================================================

describe('DurableStep: Timeout Handling', () => {
  it('handles step timeout gracefully', async () => {
    const instance = await getWorkflowInstance('graceful-timeout-test-1')

    // The workflow should handle the timeout and return a timeout error
    const result = await runWorkflow<{ error: string }>(instance)

    expect(result.error).toMatch(TIMED_OUT)
  })

  it('allows subsequent steps after timeout handling', async () => {
    const instance = await getWorkflowInstance('after-timeout-test-1')

    const result = await runWorkflow<{
      error: string
      step2Completed: boolean
    }>(instance)

    expect(result.error).toMatch(TIMED_OUT)
    expect(result.step2Completed).toBe(true)
  })

  it('respects per-step timeout configuration', async () => {
    const instance = await getWorkflowInstance('per-step-timeout-test-1')

    const result = await runWorkflow<{
      fastStepCompleted: boolean
      error: string
    }>(instance)

    expect(result.fastStepCompleted).toBe(true)
    expect(result.error).toMatch(TIMED_OUT)
  })
})

// ============================================================================
// 11. Workflow Context
// ============================================================================

describe('DurableStep: Workflow Context', () => {
  it('DurableStep can access workflow context', async () => {
    const instance = await getWorkflowInstance('context-access-test-1')

    const result = await runWorkflow<{ contextAvailable: boolean }>(instance)

    expect(result.contextAvailable).toBe(true)
  })

  it('DurableStep supports workflow-level state sharing', async () => {
    const instance = await getWorkflowInstance('state-sharing-test-1')

    const result = await runWorkflow<{
      step1SetValue: string
      step2ReadValue: string
    }>(instance)

    expect(result.step1SetValue).toBe('shared-data')
    expect(result.step2ReadValue).toBe('shared-data')
  })
})

// ============================================================================
// 12. StepMetadata Type Tests
// ============================================================================

describe('StepMetadata', () => {
  it('has required fields: id, attempt, retries', () => {
    // This is a type-level test - if the import works and the type has the
    // required fields, the DurableStep constructor and metadata access should work.
    const metadata: StepMetadata = {
      id: 'test-step',
      attempt: 1,
      retries: 3,
    }

    expect(metadata.id).toBe('test-step')
    expect(metadata.attempt).toBe(1)
    expect(metadata.retries).toBe(3)
  })
})

// ============================================================================
// 13. StepConfig Type Tests
// ============================================================================

describe('StepConfig', () => {
  it('matches Cloudflare WorkflowStepConfig shape', () => {
    const config: StepConfig = {
      retries: {
        limit: 5,
        delay: '1 second',
        backoff: 'exponential',
      },
      timeout: '30 seconds',
    }

    expect(config.retries?.limit).toBe(5)
    expect(config.retries?.delay).toBe('1 second')
    expect(config.retries?.backoff).toBe('exponential')
    expect(config.timeout).toBe('30 seconds')
  })

  it('supports numeric delay values', () => {
    const config: StepConfig = {
      retries: {
        limit: 3,
        delay: 1000,
      },
    }

    expect(config.retries?.delay).toBe(1000)
  })

  it('supports numeric timeout values', () => {
    const config: StepConfig = {
      timeout: 30000,
    }

    expect(config.timeout).toBe(30000)
  })

  it('allows omitting optional fields', () => {
    const minimalConfig: StepConfig = {}

    expect(minimalConfig.retries).toBeUndefined()
    expect(minimalConfig.timeout).toBeUndefined()
  })
})

// ============================================================================
// 14. Edge Cases
// ============================================================================

describe('DurableStep: Edge Cases', () => {
  it('handles empty input', async () => {
    const instance = await getWorkflowInstance('empty-input-test-1')

    expect(await runWorkflow(instance)).toEqual({ input: 'undefined' })
  })

  it('handles large input data', async () => {
    const instance = await getWorkflowInstance('large-input-test-1')

    const result = await runWorkflow<{ dataSize: number }>(instance)

    expect(result.dataSize).toBe(2000)
  })

  it('handles large output data', async () => {
    const instance = await getWorkflowInstance('large-output-test-1')

    const result = await runWorkflow<{ items: unknown[] }>(instance)

    expect(result.items).toHaveLength(2000)
  })

  it('handles nested step.do() calls', async () => {
    const instance = await getWorkflowInstance('nested-do-test-1')

    const result = await runWorkflow<{ nestedResult: string }>(instance)

    expect(result.nestedResult).toBe('nested-success')
  })

  it('handles concurrent workflow instances', async () => {
    // Create multiple workflow instances concurrently
    const instances = await Promise.all([
      getWorkflowInstance('concurrent-test-1'),
      getWorkflowInstance('concurrent-test-2'),
      getWorkflowInstance('concurrent-test-3'),
    ])

    const results = await Promise.all(
      instances.map((instance) => runWorkflow<{ instanceId: string }>(instance))
    )

    // Each instance should have completed with its own ID
    const ids = results.map((r) => r.instanceId)
    expect(new Set(ids).size).toBe(3) // All unique
  })
})
