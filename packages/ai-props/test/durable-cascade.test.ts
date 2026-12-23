/**
 * Tests for DurableCascadeExecutor
 */

import { describe, it, expect, vi } from 'vitest'
import {
  DurableCascadeExecutor,
  createDurableCascadeStep,
  createAIGatewayConfig,
  type AiTierHandler,
  type WorkflowStep,
  type FiveWHEvent,
} from '../src/durable-cascade.js'
import { AllTiersFailedError } from '../src/cascade.js'

/**
 * Create a mock workflow step for testing
 */
function createMockWorkflowStep(): WorkflowStep {
  return {
    do: vi.fn(
      async (name: string, configOrCallback: unknown, maybeCallback?: () => Promise<unknown>) => {
        const callback = typeof configOrCallback === 'function' ? configOrCallback : maybeCallback
        return callback?.()
      }
    ),
    sleep: vi.fn(async () => {}),
    sleepUntil: vi.fn(async () => {}),
  }
}

/** Like Workflows, it tries a failing step again: 5 times, unless `retries` says otherwise */
function createRetryingStep(): WorkflowStep {
  return {
    ...createMockWorkflowStep(),
    async do<T>(_name: string, ...args: unknown[]): Promise<T> {
      const run = args.pop() as () => Promise<T>
      const { retries } = (args[0] ?? {}) as { retries?: { limit: number } }
      for (let left = retries?.limit ?? 5; ; left--) {
        try {
          return await run()
        } catch (error) {
          if (left === 0) throw error
        }
      }
    },
  }
}

describe('DurableCascadeExecutor', () => {
  it('calls a tier once, and again only for its own retries', async () => {
    const calls = { code: 0, generative: 0 }
    const { tier, history } = await new DurableCascadeExecutor('calls', {
      code: async () => {
        calls.code++
        throw new Error('Not here')
      },
      generative: async () => {
        calls.generative++
        throw new Error('Nor here')
      },
      human: async () => 'done',
      tierConfig: { generative: { retries: { limit: 2 } } },
    }).run(createRetryingStep(), {})

    expect(calls).toEqual({ code: 1, generative: 3 })
    expect(tier).toBe('human')
    expect(history.map((result) => [result.tier, result.attempts])).toEqual([
      ['code', 1],
      ['generative', 3],
      ['human', 1],
    ])
  })

  describe('basic execution', () => {
    it('should execute code tier successfully', async () => {
      const step = createMockWorkflowStep()
      const executor = new DurableCascadeExecutor<{ value: number }, { result: number }>('test', {
        code: async (input) => ({ result: input.value * 2 }),
      })

      const result = await executor.run(step, { value: 5 })

      expect(result.value).toEqual({ result: 10 })
      expect(result.tier).toBe('code')
      expect(step.do).toHaveBeenCalled()
    })

    it('should escalate to generative tier on code failure', async () => {
      const step = createMockWorkflowStep()
      const executor = new DurableCascadeExecutor<{ value: number }, { result: number }>('test', {
        code: async () => {
          throw new Error('Code failed')
        },
        generative: async (input) => ({ result: input.value * 3 }),
      })

      const result = await executor.run(step, { value: 5 })

      expect(result.value).toEqual({ result: 15 })
      expect(result.tier).toBe('generative')
      expect(result.history).toHaveLength(2)
    })

    it('should throw AllTiersFailedError when all tiers fail', async () => {
      const step = createMockWorkflowStep()
      const executor = new DurableCascadeExecutor('test', {
        code: async () => {
          throw new Error('Code failed')
        },
        generative: async () => {
          throw new Error('Generative failed')
        },
      })

      await expect(executor.run(step, {})).rejects.toThrow(AllTiersFailedError)
    })
  })

  describe('AI binding', () => {
    it('should pass AI binding to generative tier', async () => {
      const step = createMockWorkflowStep()
      const mockAi = {
        run: vi.fn(async () => ({ response: 'AI generated content' })),
      }

      const executor = new DurableCascadeExecutor<{ prompt: string }, { content: string }>('test', {
        generative: async (input, ctx) => {
          const result = await ctx.ai.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', {
            messages: [{ role: 'user', content: input.prompt }],
          })
          return { content: result.response ?? '' }
        },
      })

      const result = await executor.run(step, { prompt: 'Hello' }, { ai: mockAi })

      expect(result.value.content).toBe('AI generated content')
      expect(mockAi.run).toHaveBeenCalled()
    })

    it('should use setAi method', async () => {
      const step = createMockWorkflowStep()
      const mockAi = {
        run: vi.fn(async () => ({ response: 'Configured AI response' })),
      }

      const executor = new DurableCascadeExecutor<{ prompt: string }, { content: string }>('test', {
        generative: async (input, ctx) => {
          const result = await ctx.ai.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', {
            messages: [{ role: 'user', content: input.prompt }],
          })
          return { content: result.response ?? '' }
        },
      }).setAi(mockAi)

      const result = await executor.run(step, { prompt: 'Test' })

      expect(result.value.content).toBe('Configured AI response')
    })
  })

  describe('human review', () => {
    it('should handle human review requests', async () => {
      const step = createMockWorkflowStep()
      const mockHumanReviewHandler = vi.fn(async () => ({
        reviewId: 'review-123',
        status: 'approved',
      }))

      const executor = new DurableCascadeExecutor<{ data: string }, { approved: boolean }>('test', {
        human: async (input, ctx) => {
          const review = await ctx.requestHumanReview({
            type: 'approval',
            data: input.data,
          })
          return { approved: review.status === 'approved' }
        },
      })

      const result = await executor.run(
        step,
        { data: 'test' },
        { humanReviewHandler: mockHumanReviewHandler }
      )

      expect(result.value.approved).toBe(true)
      expect(mockHumanReviewHandler).toHaveBeenCalledWith({
        type: 'approval',
        data: 'test',
      })
    })
  })

  describe('5W+H events', () => {
    it('should emit cascade events', async () => {
      const step = createMockWorkflowStep()
      const events: FiveWHEvent[] = []

      const executor = new DurableCascadeExecutor('test-cascade', {
        code: async () => ({ success: true }),
        actor: 'test-user',
        onEvent: (event) => events.push(event),
      })

      await executor.run(step, {})

      expect(events.length).toBeGreaterThanOrEqual(2)

      const startEvent = events.find((e) => e.what === 'cascade-start')
      expect(startEvent).toBeDefined()
      expect(startEvent!.who).toBe('test-user')

      const completeEvent = events.find((e) => e.what === 'cascade-complete')
      expect(completeEvent).toBeDefined()
    })
  })

  describe('tier configuration', () => {
    it('should apply custom success condition', async () => {
      const step = createMockWorkflowStep()
      const executor = new DurableCascadeExecutor<unknown, { valid: boolean }>('test', {
        code: async () => ({ valid: false }),
        generative: async () => ({ valid: true }),
        tierConfig: {
          code: {
            successCondition: (result) => (result as { valid: boolean }).valid,
          },
        },
      })

      const result = await executor.run(step, {})

      // Code tier returned { valid: false }, which fails successCondition
      // So it should escalate to generative
      expect(result.tier).toBe('generative')
      expect(result.value.valid).toBe(true)
    })

    it('should call onError handler on tier failure', async () => {
      const step = createMockWorkflowStep()
      const onError = vi.fn()

      const executor = new DurableCascadeExecutor('test', {
        code: async () => {
          throw new Error('Test error')
        },
        generative: async () => ({ success: true }),
        tierConfig: {
          code: {
            onError,
          },
        },
      })

      await executor.run(step, {})

      expect(onError).toHaveBeenCalledWith(expect.any(Error), 'code')
    })
  })
})

describe('createDurableCascadeStep', () => {
  it('should create executor with configured handlers', async () => {
    const step = createMockWorkflowStep()
    const cascade = createDurableCascadeStep({
      name: 'test-cascade',
      code: async (input: { value: number }) => ({ result: input.value }),
    })

    const result = await cascade.run(step, { value: 10 })

    expect(result.value).toEqual({ result: 10 })
    expect(result.tier).toBe('code')
  })

  it('should support all tier types', async () => {
    const step = createMockWorkflowStep()
    const mockAi = {
      run: vi.fn(async () => ({ response: 'agentic' })),
    }

    const cascade = createDurableCascadeStep({
      name: 'full-cascade',
      code: async () => {
        throw new Error('Skip')
      },
      generative: async () => {
        throw new Error('Skip')
      },
      agentic: async (_, ctx) => {
        const result = await ctx.ai.run('model', { messages: [] })
        return { tier: result.response }
      },
    })

    const result = await cascade.run(step, {}, { ai: mockAi })

    expect(result.tier).toBe('agentic')
    expect(result.value).toEqual({ tier: 'agentic' })
  })
})

describe('createAIGatewayConfig', () => {
  it('should create gateway configuration', () => {
    const config = createAIGatewayConfig({
      gatewayId: 'my-gateway',
      accountId: 'account-123',
      cacheTtl: 3600,
    })

    expect(config.config.gatewayId).toBe('my-gateway')
    expect(config.config.accountId).toBe('account-123')
    expect(config.config.cacheTtl).toBe(3600)
  })

  it('should generate request options', () => {
    const config = createAIGatewayConfig({
      gatewayId: 'my-gateway',
      accountId: 'account-123',
      cacheTtl: 3600,
      skipCache: false,
      metadata: { key: 'value' },
    })

    const options = config.toRequestOptions()

    expect(options).toEqual({
      gateway: {
        id: 'my-gateway',
        skipCache: false,
        cacheTtl: 3600,
        metadata: { key: 'value' },
      },
    })
  })

  it('should generate cache key', () => {
    const config = createAIGatewayConfig({
      gatewayId: 'my-gateway',
      accountId: 'account-123',
    })

    const key = config.getCacheKey({ prompt: 'test' })

    expect(key).toContain('my-gateway:')
    expect(key).toContain('prompt')
    // Different only at the end, as for two users with the same instructions
    const [one, two] = ['Ann', 'Bob'].map((user) => ({ prompt: 'x'.repeat(200), user }))
    expect(config.getCacheKey(one)).not.toBe(config.getCacheKey(two))
  })

  it('should use default values', () => {
    const config = createAIGatewayConfig({
      gatewayId: 'gateway',
      accountId: 'account',
    })

    const options = config.toRequestOptions()

    expect((options.gateway as { cacheTtl: number }).cacheTtl).toBe(0)
    expect((options.gateway as { skipCache: boolean }).skipCache).toBe(false)
  })
})

describe('without a binding or a handler', () => {
  const failure = async (tier: 'generative' | 'human', handler: AiTierHandler<string, unknown>) => {
    const executor = new DurableCascadeExecutor<string, unknown>('test', { [tier]: handler })
    const error = await executor.run(createMockWorkflowStep(), 'x').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(AllTiersFailedError)
    return (error as AllTiersFailedError).history[0]?.error?.message
  }

  it('fails a tier that uses the AI, and invents no response', async () => {
    const use: AiTierHandler<string, unknown> = async (_input, { ai }) =>
      ai.run('model', { messages: [] })
    expect(await failure('generative', use)).toMatch(/no AI binding.*setAi/)
  })

  it('fails a tier that requests a review, and invents no ID', async () => {
    const review: AiTierHandler<string, unknown> = async (_input, { requestHumanReview }) =>
      requestHumanReview({ type: 'approval', data: 1 })
    expect(await failure('human', review)).toMatch(/nobody can review.*setHumanReviewHandler/i)
  })

  it('runs a tier that uses neither', async () => {
    const executor = new DurableCascadeExecutor<string, string>('test', {
      generative: async (input) => `${input}!`,
    })
    expect((await executor.run(createMockWorkflowStep(), 'x')).value).toBe('x!')
  })
})
