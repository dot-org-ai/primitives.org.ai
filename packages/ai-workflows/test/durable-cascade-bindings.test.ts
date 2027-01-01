import { describe, expect, it } from 'vitest'
import {
  AllTiersFailed,
  DurableStep,
  type AiTierHandler,
  type WorkflowStep,
} from '../src/worker/durable-step.js'

/** Like Workflows, it saves what a step returned or threw, and gives that again after a restart */
function savedSteps() {
  const saved = new Map<string, { value: unknown } | { error: Error }>()
  const step = {
    async do(name: string, _config: unknown, run: () => Promise<unknown>) {
      if (!saved.has(name)) {
        saved.set(
          name,
          await run().then(
            (value) => ({ value }),
            (error: Error) => ({ error })
          )
        )
      }
      const result = saved.get(name)!
      if ('error' in result) throw result.error
      return result.value
    },
    sleep: async () => {},
  } as unknown as WorkflowStep
  return { saved, step }
}

const useAi: AiTierHandler<unknown, unknown> = (_input, { ai }) => ai.run('model', { messages: [] })
const askPerson: AiTierHandler<unknown, unknown> = (input, { requestHumanReview }) =>
  requestHumanReview({ type: 'approval', data: input })

describe('DurableStep.cascade() without a binding or a handler', () => {
  it.each([
    ['generative', useAi, /no AI binding.*setAi/],
    ['agentic', useAi, /no AI binding.*setAi/],
    ['human', askPerson, /nobody can review.*setHumanReviewHandler/i],
  ] as const)('fails the %s tier that needs it', async (tier, handler, reason) => {
    const { step } = savedSteps()
    const error = await DurableStep.cascade('refund', { [tier]: handler })
      .run(step, {})
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(AllTiersFailed)
    expect((error as AllTiersFailed).history).toMatchObject([{ tier, success: false }])
    expect((error as AllTiersFailed).history[0]?.error?.message).toMatch(reason)
  })

  it('tries the next tier, and tells it the reason', async () => {
    const { step } = savedSteps()
    const result = await DurableStep.cascade<unknown, unknown>('refund', {
      generative: useAi,
      human: async (_input, { previousErrors }) => previousErrors,
    }).run(step, {})
    expect(result.tier).toBe('human')
    expect(result.value).toEqual([
      { tier: 'generative', error: expect.stringMatching(/no AI binding/), attempt: 1 },
    ])
  })

  it('runs a tier that needs neither', async () => {
    const { step } = savedSteps()
    const cascade = DurableStep.cascade<unknown, unknown>('refund', {
      generative: async () => 'yes',
    })
    expect((await cascade.run(step, {})).value).toBe('yes')
  })

  it('saves no invented answer, and gives the saved failure again after a restart', async () => {
    const { saved, step } = savedSteps()
    let calls = 0
    const cascade = DurableStep.cascade<unknown, unknown>('refund', {
      generative: (input, context) => {
        calls++
        return useAi(input, context)
      },
      human: askPerson,
    })
    await expect(cascade.run(step, {})).rejects.toThrow(AllTiersFailed)
    expect([...saved.values()].every((result) => 'error' in result)).toBe(true)

    // The runtime does not call a tier again that failed before the restart
    const ai = { run: async () => ({ response: 'yes' } as never) }
    await expect(cascade.run(step, {}, { ai })).rejects.toThrow(AllTiersFailed)
    expect(calls).toBe(1)
  })
})
