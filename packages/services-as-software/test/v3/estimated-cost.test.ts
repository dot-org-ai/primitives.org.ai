/** The cost of a step whose provider reported no usage is a guess, and its event says so. */
import { beforeEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type * as AiFunctions from 'ai-functions'
import { generateObject, generateText } from 'ai-functions'
import { Agentic, Code, Generative } from 'digital-tools'
import { Service, type InvocationEvent } from '../../src/v3/index.js'

vi.mock('ai-functions', async (original) => ({
  ...(await original<typeof AiFunctions>()),
  generateObject: vi.fn(),
  generateText: vi.fn(),
}))

const charged = { openrouter: { usage: { cost: 0.5, isByok: false } } }
const known = { inputTokens: 1000, outputTokens: 1000 }
let usages: unknown[]
let providerMetadata: unknown

beforeEach(() => {
  providerMetadata = undefined
  vi.mocked(generateObject).mockImplementation(
    async () => ({ object: 'Sunny', usage: usages[0], providerMetadata } as never)
  )
  vi.mocked(generateText).mockImplementation(async (options) => {
    const { onStepFinish } = options as unknown as { onStepFinish: (step: unknown) => void }
    for (const usage of usages) onStepFinish({ usage, providerMetadata })
    return { text: 'Sunny', toolCalls: [], finishReason: 'stop' } as never
  })
})

const steps = {
  generative: Generative({ name: 'step', prompt: 'The weather' } as never),
  agentic: Agentic({ name: 'step', mode: 'autonomous', toolPermissions: [] }),
}

async function costsOf(kind: keyof typeof steps, ...given: unknown[]) {
  usages = given
  const handle = Service.define({
    $id: 'svc:weather',
    name: 'Weather',
    promise: 'Tell the weather',
    audience: 'business',
    archetype: 'transactional-workflow',
    schema: { input: z.string(), output: z.string() },
    binding: {
      cascade: [steps[kind], Code({ name: 'next', handler: (input: unknown) => input })],
      clarificationPolicy: { enabled: false },
    },
  } as never).invoke('Rome' as never)
  handle.result.catch(() => {})
  const costs: Array<InvocationEvent<unknown> & { kind: 'cost-incurred' }> = []
  for await (const event of handle.events) if (event.kind === 'cost-incurred') costs.push(event)
  return costs
}

it.each([
  ['generative', [undefined]],
  ['generative', [{}]],
  ['generative', [{ inputTokens: undefined, outputTokens: undefined }]],
  ['generative', [{ inputTokens: 0, outputTokens: 0 }]],
  ['generative', [{ inputTokens: 1000, outputTokens: undefined }]],
  ['generative', [{ inputTokens: 0, outputTokens: 1000 }]],
  ['agentic', [undefined]],
  // One call without usage makes the whole amount a guess
  ['agentic', [known, {}, known]],
] as const)('marks the cost of a %s step with the usage %j', async (kind, given) => {
  const [cost, next] = await costsOf(kind, ...given)
  expect(cost).toMatchObject({ functionRef: 'step', estimated: true })
  expect(cost!.cost.amount).toBeGreaterThan(0n)
  // Code costs nothing, and that is no guess
  expect(next).not.toHaveProperty('estimated')
})

it('keeps the amount for a call without usage', async () => {
  const [cost] = await costsOf('generative', undefined)
  // A tenth of a cent
  expect(cost!.costUsd).toBe(0.001)
  expect(cost!.cost.amount).toBe(100_000n)
})

it.each([
  ['generative', [known]],
  ['generative', [{ inputTokens: 1000, outputTokens: 0 }]],
  ['agentic', [known, known]],
] as const)('does not mark the cost of a %s step with the usage %j', async (kind, given) => {
  const [cost] = await costsOf(kind, ...given)
  expect(cost).toMatchObject({ functionRef: 'step' })
  expect(cost).not.toHaveProperty('estimated')
})

it.each(['generative', 'agentic'] as const)(
  'does not mark the cost of a %s step that the provider reported, also without usage',
  async (kind) => {
    providerMetadata = charged
    const costs = await costsOf(kind, undefined)
    expect(costs).toHaveLength(2)
    expect(costs[0]!.costUsd).toBe(0.5)
    expect(costs[0]!.cost.amount).toBe(50_000_000n)
    // The code step after it
    expect(costs[1]).toMatchObject({ costUsd: 0, cost: { amount: 0n } })
    expect(costs[0]).not.toHaveProperty('estimated')
  }
)

it('adds up what the calls of an agentic step cost, also below a millionth of a cent', async () => {
  providerMetadata = { openrouter: { usage: { cost: 1e-9, isByok: false } } }
  const [cost] = await costsOf('agentic', known, known)
  expect(cost!.costUsd).toBeCloseTo(2e-9, 15)
})

it('sends one event for a generative step, also when its answer is of no use', async () => {
  // The other one is that of the code step
  expect(await costsOf('generative', known)).toHaveLength(2)
  const error = Object.assign(new Error('Cut off'), { usage: undefined })
  vi.mocked(generateObject).mockRejectedValue(error)
  const costs = await costsOf('generative', undefined)
  expect(costs).toHaveLength(1)
  expect(costs[0]).toMatchObject({ functionRef: 'step', estimated: true })
})
