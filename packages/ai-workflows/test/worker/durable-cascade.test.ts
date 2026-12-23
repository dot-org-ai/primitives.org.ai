/**
 * DurableStep.cascade() Tests
 *
 * Tests for DurableStep.cascade() - durable tiered execution pattern that
 * combines code -> generative -> agentic -> human escalation with
 * Cloudflare Workflows durability guarantees.
 *
 * Uses @cloudflare/vitest-pool-workers - NO MOCKS.
 * Tests run against real Cloudflare Workflows bindings with AI Gateway.
 *
 * Bead: aip-9390
 *
 * @packageDocumentation
 */

import { describe, it, expect } from 'vitest'
import { env } from 'cloudflare:test'
import {
  DurableStep,
  type CascadeConfig,
  type CascadeTierConfig,
  type CascadeResult,
  type CascadeContext,
} from '../../src/worker/durable-step.js'
import type { FiveWHEvent } from '../../src/cascade-context.js'

interface TestEnv {
  WORKFLOW: Workflow
  CASCADE_FAILURES: KVNamespace
  AI: Ai
  AI_GATEWAY: AiGateway
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Get a workflow instance from the binding.
 */
async function getWorkflowInstance(name?: string): Promise<WorkflowInstance> {
  const instance = await env.WORKFLOW.create({
    id: name ?? crypto.randomUUID(),
  })
  return instance
}

/**
 * Run a workflow and wait for it to complete.
 */
async function runWorkflow<T>(instance: WorkflowInstance): Promise<T> {
  let status = await instance.status()
  while (status.status === 'queued' || status.status === 'running') {
    await new Promise((resolve) => setTimeout(resolve, 100))
    status = await instance.status()
  }
  if (status.status === 'errored') {
    const failure = await (env as TestEnv).CASCADE_FAILURES.get<{ message: string }>(
      instance.id,
      'json'
    )
    if (failure) throw Object.assign(new Error(failure.message), failure)
    throw Error(status.error?.message ?? 'Missing workflow exception')
  }
  expect(status.status).toBe('complete')
  return status.output as T
}

// ============================================================================
// 1. DurableStep.cascade() - Static Method Existence
// ============================================================================

describe('DurableStep.cascade()', () => {
  describe('static method existence', () => {
    it('should expose DurableStep.cascade() as a static method', () => {
      // DurableStep.cascade() should be a static factory method
      expect(DurableStep.cascade).toBeDefined()
      expect(typeof DurableStep.cascade).toBe('function')
    })

    it('should create a DurableCascadeStep with cascade configuration', () => {
      const cascadeStep = DurableStep.cascade('process-refund', {
        code: async (_input) => ({ approved: true }),
      })

      expect(cascadeStep).toBeDefined()
      expect(cascadeStep.name).toBe('process-refund')
    })

    it('should return a DurableCascadeStep that can be run with workflow step', async () => {
      const cascadeStep = DurableStep.cascade('test-cascade', {
        code: async (_input) => ({ result: 'code' }),
      })

      // Should have a run method like regular DurableStep
      expect(cascadeStep.run).toBeDefined()
      expect(typeof cascadeStep.run).toBe('function')
    })
  })

  // ============================================================================
  // 2. Cascade Tier Definition
  // ============================================================================

  describe('cascade tier definition', () => {
    it('should accept code tier handler', () => {
      const cascadeStep = DurableStep.cascade('code-only', {
        code: async (input: { amount: number }) => {
          if (input.amount < 100) {
            return { approved: true, reason: 'Auto-approved small amount' }
          }
          throw new Error('Amount too large for code tier')
        },
      })

      expect(cascadeStep).toBeDefined()
    })

    it('should accept generative tier handler with AI context', () => {
      const cascadeStep = DurableStep.cascade('with-generative', {
        code: async (_input) => {
          throw new Error('Escalate to generative')
        },
        generative: async (input, ctx) => {
          // ctx should have ai binding for AI Gateway
          const result = await ctx.ai.run('@cf/ibm-granite/granite-4.0-h-micro', {
            messages: [{ role: 'user', content: `Process: ${JSON.stringify(input)}` }],
          })
          return { decision: result.response }
        },
      })

      expect(cascadeStep).toBeDefined()
    })

    it('should accept agentic tier handler with tools', () => {
      const cascadeStep = DurableStep.cascade('with-agentic', {
        code: async (_input) => {
          throw new Error('Escalate to agentic')
        },
        agentic: async (input, ctx) => {
          // Agentic tier can use tools and make multiple AI calls
          const analysis = await ctx.ai.run('@cf/ibm-granite/granite-4.0-h-micro', {
            messages: [{ role: 'user', content: 'Analyze this request' }],
          })
          return { agentDecision: analysis.response }
        },
      })

      expect(cascadeStep).toBeDefined()
    })

    it('should accept human tier handler for human-in-the-loop', () => {
      const cascadeStep = DurableStep.cascade('with-human', {
        code: async (_input) => {
          throw new Error('Escalate to human')
        },
        human: async (input, ctx) => {
          // Human tier should create a human review request and wait
          const reviewId = await ctx.requestHumanReview({
            type: 'refund-approval',
            data: input,
            assignee: 'finance-team',
          })
          return { reviewId, status: 'pending-human' }
        },
      })

      expect(cascadeStep).toBeDefined()
    })

    it('should accept all four tiers in a complete cascade', () => {
      const cascadeStep = DurableStep.cascade('full-cascade', {
        code: async (input) => {
          // Try deterministic rules first
          if (input.amount < 50) return { approved: true }
          throw new Error('Needs AI review')
        },
        generative: async (input, ctx) => {
          // Try simple AI decision
          const result = await ctx.ai.run('@cf/ibm-granite/granite-4.0-h-micro', {
            messages: [{ role: 'user', content: 'Should we approve?' }],
          })
          if (result.response.includes('yes')) return { approved: true }
          throw new Error('Needs deeper analysis')
        },
        agentic: async (input, ctx) => {
          // Try agentic reasoning with tools
          const analysis = await ctx.ai.run('@cf/ibm-granite/granite-4.0-h-micro', {
            messages: [{ role: 'user', content: 'Deep analysis needed' }],
          })
          if (analysis.response.includes('approve')) return { approved: true }
          throw new Error('Needs human review')
        },
        human: async (input, ctx) => {
          // Fall back to human
          return ctx.requestHumanReview({ type: 'manual-review', data: input })
        },
      })

      expect(cascadeStep).toBeDefined()
    })
  })

  // ============================================================================
  // 3. Cascade Execution Order
  // ============================================================================

  describe('cascade execution order', () => {
    it('should execute tiers in order: code -> generative -> agentic -> human', async () => {
      const instance = await getWorkflowInstance('cascade-order-test-1')

      const result = await runWorkflow<{
        executionOrder: string[]
        finalTier: string
      }>(instance)

      expect(result.executionOrder).toEqual(['code', 'generative', 'agentic', 'human'])
      expect(result.finalTier).toBe('human')
    })

    it('should short-circuit when a tier succeeds', async () => {
      const instance = await getWorkflowInstance('cascade-shortcircuit-test-1')

      const result = await runWorkflow<{
        executedTiers: string[]
        successTier: string
        value: unknown
      }>(instance)

      // If code tier succeeds, should not execute other tiers
      expect(result.executedTiers).toEqual(['code'])
      expect(result.successTier).toBe('code')
    })

    it('should escalate to next tier on failure', async () => {
      const instance = await getWorkflowInstance('cascade-escalate-test-1')

      const result = await runWorkflow<{
        executedTiers: string[]
        successTier: string
        errors: Array<{ tier: string; error: string }>
      }>(instance)

      // Code fails, generative succeeds
      expect(result.executedTiers).toEqual(['code', 'generative'])
      expect(result.successTier).toBe('generative')
      expect(result.errors).toHaveLength(1)
      expect(result.errors[0].tier).toBe('code')
    })

    it('should skip unconfigured tiers gracefully', async () => {
      const instance = await getWorkflowInstance('cascade-skip-test-1')

      const result = await runWorkflow<{
        executedTiers: string[]
        skippedTiers: string[]
        successTier: string
      }>(instance)

      // Only code and human configured, generative and agentic skipped
      expect(result.executedTiers).toEqual(['code', 'human'])
      expect(result.skippedTiers).toEqual(['generative', 'agentic'])
      expect(result.successTier).toBe('human')
    })
  })

  // ============================================================================
  // 4. AI Tier -> Human Tier Fallback
  // ============================================================================

  describe('AI to human fallback', () => {
    it('should escalate from generative to human when AI fails', async () => {
      const instance = await getWorkflowInstance('ai-human-fallback-test-1')

      const result = await runWorkflow<{
        aiTierFailed: boolean
        humanTierInvoked: boolean
        finalResult: unknown
      }>(instance)

      expect(result.aiTierFailed).toBe(true)
      expect(result.humanTierInvoked).toBe(true)
    })

    it('gives the errors of earlier tiers to the human tier', async () => {
      const instance = await getWorkflowInstance('ai-error-context-test-1')

      expect(await runWorkflow(instance)).toEqual({
        humanReviewContext: {
          previousTierErrors: [{ tier: 'generative', error: 'AI processing failed', attempt: 1 }],
        },
      })
    })
  })

  // ============================================================================
  // 5. Multiple AI Providers (Fast Model -> Slow Model)
  // ============================================================================

  describe('multiple AI providers cascade', () => {
    it('should support fast model before slow model in generative tier', async () => {
      const instance = await getWorkflowInstance('fast-slow-model-test-1')

      const result = await runWorkflow<{
        modelUsed: string
        attemptedModels: string[]
        response: string
      }>(instance)

      // The binding records the models that it was asked for. The fast one fails.
      expect(result).toEqual({
        modelUsed: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
        attemptedModels: [
          '@cf/ibm-granite/granite-4.0-h-micro',
          '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
        ],
        response: 'Hello from @cf/meta/llama-3.3-70b-instruct-fp8-fast',
      })
    })

    it('should cascade through model tiers within generative tier', async () => {
      const instance = await getWorkflowInstance('model-cascade-test-1')

      const result = await runWorkflow<{
        modelAttempts: Array<{
          model: string
          success: boolean
          latencyMs: number
        }>
        finalModel: string
      }>(instance)

      expect(result.modelAttempts.map(({ model, success }) => [model, success])).toEqual([
        ['fast', false],
        ['slow', true],
      ])
      // Each model answers after 20 ms on the clock that measures it
      for (const { latencyMs } of result.modelAttempts) expect(latencyMs).toBeGreaterThanOrEqual(20)
      expect(result.finalModel).toBe('slow')
    })
  })

  // ============================================================================
  // 6. Tier Timeout Configuration
  // ============================================================================

  describe('tier timeout configuration', () => {
    it('gives each tier its own timeout, or else the default one', async () => {
      const instance = await getWorkflowInstance('tier-timeout-config-test-1')

      const timeouts = (code: number, generative: number, agentic: number, human: number) => [
        ['timeouts-code-attempt-1', `${code} milliseconds`],
        ['timeouts-generative-attempt-1', `${generative} milliseconds`],
        ['timeouts-agentic-attempt-1', `${agentic} milliseconds`],
        ['timeouts-human-attempt-1', `${human} milliseconds`],
      ]
      expect(await runWorkflow(instance)).toEqual({
        defaults: timeouts(5_000, 30_000, 300_000, 86_400_000),
        own: timeouts(1_000, 2_000, 3_000, 4_000),
      })
    })

    it('should escalate on tier timeout', async () => {
      const instance = await getWorkflowInstance('timeout-escalation-test-1')

      const result = await runWorkflow<{
        timedOutTier: string
        escalatedToTier: string
        timeoutError: string
        finished: boolean
      }>(instance)

      expect(result.timedOutTier).toBe('code')
      expect(result.escalatedToTier).toBe('generative')
      // The words of the Workflows runtime
      expect(result.timeoutError).toContain('Execution timed out after 50ms')
      expect(result.finished).toBe(false)
    })

    it('should record timeout in tier result', async () => {
      const instance = await getWorkflowInstance('timeout-record-test-1')

      const result = await runWorkflow<{
        tierResults: Array<{
          tier: string
          timedOut: boolean
          duration: number
          configuredTimeout: number
        }>
      }>(instance)

      expect(result.tierResults.map(({ tier, timedOut }) => [tier, timedOut])).toEqual([
        ['code', true],
        ['generative', false],
      ])
      const { duration, configuredTimeout } = result.tierResults[0]!
      expect(configuredTimeout).toBe(100)
      // Not the full timeout: in workerd, a timer can end early by the clock
      expect(duration).toBeGreaterThan(0)
    })

    it('should support total cascade timeout', async () => {
      const instance = await getWorkflowInstance('total-timeout-test-1')

      // Cascade with 60s total timeout
      await expect(runWorkflow(instance)).rejects.toMatchObject({
        name: 'CascadeTimeout',
        message: expect.stringMatching(/cascade timed out/i),
        timeout: 1,
      })
    })
  })

  // ============================================================================
  // 7. Tier Success Conditions
  // ============================================================================

  describe('tier success conditions', () => {
    it('should treat thrown error as failure and escalate', async () => {
      const instance = await getWorkflowInstance('throw-failure-test-1')

      expect(await runWorkflow(instance)).toEqual({
        tier: 'generative',
        history: [
          { tier: 'code', success: false, error: 'Code tier failed' },
          { tier: 'generative', success: true, value: { approved: true } },
        ],
      })
    })

    it('escalates a result that misses its success condition, and keeps it in the history', async () => {
      const instance = await getWorkflowInstance('success-condition-test-1')

      expect(await runWorkflow(instance)).toEqual({
        tier: 'human',
        history: [
          { tier: 'code', success: true, value: { confidence: 0.5 } },
          { tier: 'human', success: true, value: { confidence: 1 } },
        ],
        seen: [{ tier: 'code', error: 'Success condition not met', attempt: 1 }],
      })
    })

    it('uses the timeout of tierConfig, unless timeouts has one', async () => {
      const instance = await getWorkflowInstance('tier-timeout-test-1')

      // The code tier would take 5 s by default, and the generative tier 60 s by its tierConfig
      const message = expect.stringContaining('Execution timed out after 50ms')
      expect(await runWorkflow(instance)).toEqual({
        tier: 'human',
        timedOut: [
          ['code', message],
          ['generative', message],
        ],
      })
    })

    it('calls a tier once, and again only for its own retries', async () => {
      const instance = await getWorkflowInstance('cascade-calls-test-1')

      expect(await runWorkflow(instance)).toEqual({
        calls: { code: 1, generative: 3, agentic: 1 },
        tier: 'human',
        attempts: [
          ['code', 1],
          ['generative', 3],
          ['agentic', 1],
          ['human', 1],
        ],
      })
    })

    it('waits between the retries of a tier, as long as its backoff says', async () => {
      const instance = await getWorkflowInstance('cascade-waits-test-1')

      const { waits, ms } = await runWorkflow<{ waits: Array<[string, number]>; ms: number }>(
        instance
      )

      const expected = {
        constant: [100, 100, 100],
        linear: [100, 200, 300],
        exponential: [100, 200, 400],
        undefined: [100, 100, 100],
      }
      expect(waits).toEqual(
        Object.entries(expected).flatMap(([backoff, delays]) =>
          delays.map((delay, i) => [`waits-${backoff}-code-retry-wait-${i + 1}`, delay])
        )
      )
      // 1.9 seconds in all. This only tells that the waits took place.
      expect(ms).toBeGreaterThan(900)
    })
  })

  // ============================================================================
  // 8. Tier Result Merging
  // ============================================================================

  describe('tier result merging', () => {
    it('should accumulate results from all attempted tiers', async () => {
      const instance = await getWorkflowInstance('result-accumulate-test-1')

      expect(await runWorkflow(instance)).toEqual({
        allTierResults: [
          { tier: 'code', status: 'failed' },
          { tier: 'generative', result: { success: true }, status: 'success' },
        ],
      })
    })

    it('should provide access to individual tier results', async () => {
      const instance = await getWorkflowInstance('individual-results-test-1')

      const result = await runWorkflow<CascadeResult<unknown>>(instance)

      expect(result.history).toBeDefined()
      expect(Array.isArray(result.history)).toBe(true)
      expect(result.history[0]).toHaveProperty('tier')
      expect(result.history[0]).toHaveProperty('success')
      expect(result.history[0]).toHaveProperty('duration')
    })

    it('should preserve tier metadata in results', async () => {
      const before = Date.now()
      const instance = await getWorkflowInstance('tier-metadata-test-1')

      const result = await runWorkflow<{
        tierMetadata: Array<{
          tier: string
          startTime: number
          endTime: number
          latencyMs: number
          attempts: number
        }>
      }>(instance)

      // The code tier fails twice, and each of its three calls takes 20 ms
      expect(result.tierMetadata.map(({ tier, attempts }) => [tier, attempts])).toEqual([
        ['code', 3],
      ])
      const { startTime, endTime, latencyMs } = result.tierMetadata[0]!
      expect(startTime).toBeGreaterThanOrEqual(before)
      expect(endTime - startTime).toBeGreaterThanOrEqual(60)
      expect(latencyMs).toBeGreaterThanOrEqual(60)
    })
  })

  // ============================================================================
  // 9. Error Propagation Through Tiers
  // ============================================================================

  describe('error propagation through tiers', () => {
    it('should propagate error to next tier with context', async () => {
      const instance = await getWorkflowInstance('error-propagate-test-1')

      expect(await runWorkflow(instance)).toEqual({
        receivedErrors: [{ fromTier: 'code', error: 'Code error' }],
        currentTier: 'generative',
      })
    })

    it('should accumulate errors from all failed tiers', async () => {
      const instance = await getWorkflowInstance('error-accumulate-test-1')

      const { allErrors } = await runWorkflow<{
        allErrors: Array<{ tier: string; error: string }>
      }>(instance)

      expect(allErrors.map(({ tier, error }) => [tier, error])).toEqual([
        ['code', 'Code failed'],
        ['generative', 'Generative failed'],
      ])
    })

    it('should throw AllTiersFailedError when all tiers fail', async () => {
      const instance = await getWorkflowInstance('all-tiers-fail-test-1')

      await expect(runWorkflow(instance)).rejects.toThrow(/all.*tiers.*failed/i)
    })

    it('should include error history in AllTiersFailedError', async () => {
      const instance = await getWorkflowInstance('error-history-test-1')

      await expect(runWorkflow(instance)).rejects.toMatchObject({
        name: 'AllTiersFailed',
        history: [expect.objectContaining({ tier: 'code', success: false })],
      })
    })

    it('should support custom error handlers per tier', async () => {
      const instance = await getWorkflowInstance('custom-error-handler-test-1')

      expect(await runWorkflow(instance)).toEqual({
        errorHandled: true,
        handlerTier: 'code',
        recoveredValue: { recovered: true },
      })
    })
  })

  // ============================================================================
  // 10. Durable Cascade Checkpoints
  // ============================================================================

  describe('durable cascade checkpoints', () => {
    it('gets saved results after a restart, and calls only the tier that did not end', async () => {
      const instance = await getWorkflowInstance('cascade-resume-test-1')

      expect(await runWorkflow(instance)).toEqual({
        interrupted: 'All cascade tiers failed',
        saved: {
          'resume-code-attempt-1': { amount: 100, confidence: 0.5 },
          'resume-generative-attempt-1': { approved: true },
        },
        calls: ['code', 'generative', 'generative'],
        tier: 'generative',
        value: { approved: true },
      })
    })
  })

  // ============================================================================
  // 11. 5W+H Audit Trail
  // ============================================================================

  describe('5W+H audit trail', () => {
    it('says who did what, when, where, why and how', async () => {
      const instance = await getWorkflowInstance('audit-test-1')
      const before = Date.now()

      const events = await runWorkflow<Array<FiveWHEvent>>(instance)

      const reason = 'Amount too large'
      expect(events.map(({ what, why, how }) => [what, how.status, why])).toEqual([
        ['cascade-start', 'running', undefined],
        ['tier-code-execute', 'running', undefined],
        ['tier-code-execute', 'failed', reason],
        ['escalate-to-generative', 'running', reason],
        ['tier-generative-execute', 'running', undefined],
        ['tier-generative-execute', 'completed', undefined],
        ['cascade-complete', 'completed', undefined],
      ])
      for (const { who, where } of events) expect([who, where]).toEqual(['refund-bot', 'audit'])
      const times = events.map(({ when }) => when as number)
      expect(times).toEqual([...times].sort((a, b) => a - b))
      expect(times[0]).toBeGreaterThan(before - 60_000)
      expect(events.map(({ how }) => how.metadata)).toEqual([
        { input: { amount: 100 } },
        { tier: 'code' },
        { tier: 'code', error: reason, attempts: 1 },
        { fromTier: 'code', toTier: 'generative' },
        { tier: 'generative' },
        { tier: 'generative', result: { approved: true }, attempts: 1 },
        { tier: 'generative', value: { approved: true } },
      ])
    })
  })

  // ============================================================================
  // 12. AI Gateway Integration
  // ============================================================================

  describe('AI Gateway integration', () => {
    it('should give the AI binding of the caller to the generative tier', async () => {
      const instance = await getWorkflowInstance('ai-gateway-binding-test-1')

      const result = await runWorkflow<{
        modelsCalled: string[]
        gatewayResponse: unknown
      }>(instance)

      expect(result).toEqual({
        modelsCalled: ['@cf/ibm-granite/granite-4.0-h-micro'],
        gatewayResponse: { response: { response: 'Hello' } },
      })
    })

    it('should provide AI context to tier handlers', async () => {
      const instance = await getWorkflowInstance('ai-context-test-1')

      const result = await runWorkflow<{
        contextHasAi: boolean
        aiBindingType: string
      }>(instance)

      expect(result.contextHasAi).toBe(true)
      expect(result.aiBindingType).toBe('function')
    })

    it('fails a tier without its binding or handler, and invents nothing', async () => {
      const instance = await getWorkflowInstance('no-binding-test-1')
      expect(await runWorkflow(instance)).toEqual([
        expect.stringMatching(/no AI binding/),
        expect.stringMatching(/Nobody can review/),
      ])
    })
  })

  // ============================================================================
  // 13. Integration with Existing CascadeExecutor
  // ============================================================================

  describe('CascadeExecutor integration', () => {
    it('should use CascadeContext for tracing', async () => {
      const instance = await getWorkflowInstance('cascade-context-test-1')

      const result = await runWorkflow<{
        cascadeContext: {
          correlationId: string
          steps: Array<{ name: string; status: string }>
        }
      }>(instance)

      expect(result.cascadeContext.correlationId).toMatch(/./)
      expect(result.cascadeContext.steps).toEqual([{ name: 'code', status: 'completed' }])
    })

    it('measures each tier and the whole cascade', async () => {
      const instance = await getWorkflowInstance('metrics-test-1')

      const { totalDuration, tierDurations } = await runWorkflow<CascadeResult['metrics']>(instance)

      // Each tier takes at least 20 ms by the clock that measures it
      expect(Object.keys(tierDurations)).toEqual(['code', 'generative'])
      const { code, generative } = tierDurations as { code: number; generative: number }
      expect(code).toBeGreaterThanOrEqual(20)
      expect(generative).toBeGreaterThanOrEqual(20)
      expect(totalDuration).toBeGreaterThanOrEqual(code + generative)
    })
  })
})

// ============================================================================
// 14. CascadeConfig Type Tests (Compile-time)
// ============================================================================

describe('CascadeConfig types', () => {
  it('should define CascadeTierConfig type', () => {
    // This is a compile-time type test
    const tierConfig: CascadeTierConfig = {
      timeout: 5000,
      retries: { limit: 3, delay: 1000, backoff: 'exponential' },
      successCondition: (result) => result.confidence > 0.9,
    }

    expect(tierConfig.timeout).toBe(5000)
  })

  it('should define CascadeConfig with all tiers', () => {
    const config: CascadeConfig<{ approved: boolean }> = {
      code: async (_input) => ({ approved: true }),
      generative: async (_input, _ctx) => ({ approved: true }),
      agentic: async (_input, _ctx) => ({ approved: true }),
      human: async (_input, _ctx) => ({ approved: true }),
      timeouts: {
        code: 5000,
        generative: 30000,
        agentic: 300000,
        human: 86400000,
      },
      totalTimeout: 100000,
      onEvent: (event) => console.log(event),
    }

    expect(config.code).toBeDefined()
    expect(config.timeouts?.code).toBe(5000)
  })

  it('should define CascadeResult type', () => {
    const result: CascadeResult<{ approved: boolean }> = {
      value: { approved: true },
      tier: 'code',
      history: [
        {
          tier: 'code',
          success: true,
          value: { approved: true },
          duration: 100,
        },
      ],
      skippedTiers: ['generative', 'agentic', 'human'],
      context: {
        correlationId: 'test-123',
        steps: [],
      } as CascadeContext,
      metrics: {
        totalDuration: 100,
        tierDurations: { code: 100 },
      },
    }

    expect(result.value.approved).toBe(true)
    expect(result.tier).toBe('code')
  })
})
