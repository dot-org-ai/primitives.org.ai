/** What failed is not shown as an empty or a bad result */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MockLanguageModelV3 } from 'ai/test'
import { generate } from '../src/index.js'
import { runEval } from '../src/eval/runner.js'
import type { EvalModel } from '../src/eval/models.js'
import { memoryAdapter } from '../src/batch/memory.js'
import type * as aiProvidersModule from 'ai-providers'

const fixture = vi.hoisted(() => ({ model: undefined as unknown }))
vi.mock('ai-providers', async (importActual) => ({
  ...(await importActual<typeof aiProvidersModule>()),
  model: async () => fixture.model,
}))

describe('categorized lists', () => {
  const lists = (data: string) => {
    fixture.model = new MockLanguageModelV3({
      doGenerate: async () => ({
        content: [{ type: 'text', text: JSON.stringify({ categories: ['pros'], data }) }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        },
        warnings: [],
      }),
    })
    return generate('lists', 'Hi')
  }

  it('are what the model gave', async () => {
    expect(await lists('{"pros":["a"],"cons":[]}')).toEqual({ pros: ['a'], cons: [] })
  })

  it.each(['pros: a, b', '{"pros":["a"', '{"pros":"a"}', 'null', '["a"]', '{}'])(
    'fail when the model gave %s',
    async (data) => {
      await expect(lists(data)).rejects.toThrow(`The model gave no lists in JSON, but: ${data}`)
    }
  )
})

it.each(['google', undefined] as const)('a batch in memory names the provider %s', async (name) => {
  const options = { model: 'm', ...(name && { provider: name }) }
  const { job, completion } = await memoryAdapter.submit([], options)
  await completion
  expect(job.provider).toBe(name ?? 'openai')
  expect((await memoryAdapter.getStatus(job.id)).provider).toBe(name ?? 'openai')
})

describe('runEval()', () => {
  const output = vi.fn()
  beforeEach(() => output.mockClear())
  const run = (
    scorer: () => number,
    second?: () => number,
    task = async () => 'x',
    quiet = false
  ) =>
    runEval({
      quiet,
      name: 'e',
      cases: [{ name: 'c', input: 1 }],
      models: [{ id: 'm', name: 'M' } as EvalModel],
      task,
      scorers: [
        { name: 'a', scorer },
        { name: 'b', scorer: second ?? (() => 1) },
      ],
      output,
    })
  const broken = () => {
    throw new Error('no key')
  }

  it('leaves a scorer that failed out of the averages', async () => {
    const summary = await run(broken)
    expect(summary).toMatchObject({ avgScore: 1, byModel: { m: { avgScore: 1, count: 1 } } })
    expect(summary.results[0]!.scores).toEqual([
      { name: 'a', score: null, error: 'Error: no key' },
      { name: 'b', score: 1 },
    ])
    expect(summary.failedScorers).toBe(1)
    const text = output.mock.calls.join('\n')
    expect(text).toContain('Scorer a: Error: no key')
    expect(text).toContain('WARN M | c | 100% (1 of 2 scorers failed)')
    expect(text).toContain('Failed scorers: 1, not in the averages')
  })

  it('says also with `quiet` that scorers failed, but not that none did', async () => {
    await run(broken, undefined, undefined, true)
    expect(output.mock.calls).toEqual([['   e: Failed scorers: 1, not in the averages']])
    output.mockClear()
    expect(await run(() => 1, undefined, undefined, true)).toMatchObject({ failedScorers: 0 })
    expect(output).not.toHaveBeenCalled()
  })

  it('has no score when all scorers failed', async () => {
    const summary = await run(broken, () => NaN)
    expect(summary).toMatchObject({ avgScore: null, byModel: { m: { avgScore: null } } })
    expect(output.mock.calls.join('\n')).toContain('Overall: no score')
  })

  it('counts a task that failed as 0', async () => {
    const summary = await run(
      () => 1,
      () => 1,
      async () => broken()
    )
    expect(summary).toMatchObject({ avgScore: 0, results: [{ error: 'Error: no key' }] })
  })
})
