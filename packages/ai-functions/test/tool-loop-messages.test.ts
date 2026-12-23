import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { AgenticLoop, type LoopOptions, type Message, type StepInfo } from '../src/index.js'

const tools: LoopOptions['tools'] = [
  {
    name: 'double',
    description: 'Doubles a number',
    parameters: z.object({ n: z.number() }),
    execute: async ({ n }) => n * 2,
  },
  {
    name: 'nothing',
    description: 'Returns nothing',
    parameters: z.object({}),
    execute: async () => undefined,
  },
  {
    name: 'fail',
    description: 'Always fails',
    parameters: z.object({}),
    execute: async () => {
      throw new Error('broken')
    },
  },
]

const calls = [
  { id: 'call-1', name: 'double', arguments: { n: 2 } },
  { id: 'call-2', name: 'fail', arguments: {} },
  { id: 'call-3', name: 'nothing', arguments: {} },
]

const model = () => ({
  generate: vi
    .fn()
    .mockResolvedValueOnce({ text: 'Let me see', toolCalls: calls, finishReason: 'tool_call' })
    .mockResolvedValue({ text: 'done', finishReason: 'stop' }),
})

async function run(
  method: 'run' | 'stream',
  options: Partial<LoopOptions> = {},
  { generate }: Pick<ReturnType<typeof model>, 'generate'> = model(),
  system?: string
) {
  const steps: StepInfo[] = []
  const loop = new AgenticLoop({ tools, maxSteps: 5, onStep: (s) => steps.push(s), ...options })
  const input = { model: { generate }, prompt: 'go', ...(system !== undefined && { system }) }
  if (method === 'run') return { result: await loop.run(input), generate, steps, events: [] }
  const events: string[] = []
  const stream = loop.stream(input)
  for (;;) {
    const next = await stream.next()
    if (next.done) return { result: next.value, generate, steps, events }
    events.push(next.value.type)
  }
}

const prompt: Message = { role: 'user', content: 'go' }
const turn: Message[] = [
  { role: 'assistant', content: 'Let me see', tool_calls: calls },
  { role: 'tool', content: '4', tool_call_id: 'call-1' },
  { role: 'tool', content: '{"error":"broken"}', isError: true, tool_call_id: 'call-2' },
  { role: 'tool', content: 'null', tool_call_id: 'call-3' },
]

describe.each(['run', 'stream'] as const)('AgenticLoop.%s()', (method) => {
  it('gives the model its tool calls before their results, linked by ID', async () => {
    const { result, generate } = await run(method)
    expect(generate.mock.calls[1]![0].messages).toEqual([prompt, ...turn])
    expect(result.messages).toEqual([prompt, ...turn, { role: 'assistant', content: 'done' }])
  })

  it.each([
    ['no system prompt', undefined, []],
    ['a system prompt', 'Be brief', [{ role: 'system', content: 'Be brief' }]],
  ])('sends the prompt at every step with %s', async (_, system, first) => {
    const answer = { generate: vi.fn(async () => ({ text: 'done' })) }
    await run(method, {}, answer as never, system)
    const several = model()
    await run(method, {}, several, system)
    const requests = [answer, several].map(({ generate }) =>
      (generate.mock.calls as unknown as [{ messages: Message[] }][]).map(([r]) => r.messages)
    )
    expect(requests).toEqual([
      [[...first, prompt]],
      [
        [...first, prompt],
        [...first, prompt, ...turn],
      ],
    ])
  })

  it.each([
    ['an empty message', new Error(''), 'The tool failed without a message'],
    ['a string', 'out of paper', 'out of paper'],
    ['an empty string', '', 'The tool failed without a message'],
    ['nothing', undefined, 'The tool failed without a message'],
    ['an object with a message', { message: 'odd' }, 'odd'],
    ['a plain object', { code: 7 }, '{"code":7}'],
    ['a message that is no text', { message: { code: 7 } }, '{"message":{"code":7}}'],
    ['an empty object', {}, 'The tool failed without a message'],
    ['an object that JSON cannot express', { n: 1n }, 'The tool failed without a message'],
    ['a number', 0, '0'],
  ])('counts a tool that throws %s as failed', async (_, thrown, error) => {
    const execute = async () => {
      throw thrown
    }
    const fail = { ...tools[2]!, execute }
    const { result, generate } = await run(method, { tools: [fail], continueOnError: false }, {
      generate: vi.fn().mockResolvedValue({ toolCalls: [calls[1]] }),
    } as never)
    expect(generate).toHaveBeenCalledOnce()
    expect(result).toMatchObject({ stopReason: 'error', toolCalls: [{ error }] })
    expect(result.messages.at(-1)).toMatchObject({
      isError: true,
      content: JSON.stringify({ error }),
    })
  })

  it.each([{}, { continueOnError: true }])('goes on after a failed tool with %j', async (o) => {
    const { result, generate } = await run(method, o)
    expect(generate).toHaveBeenCalledTimes(2)
    expect(result).toMatchObject({ text: 'done', stopReason: 'stop' })
  })

  it('stops after the step of a failed tool if continueOnError is false', async () => {
    const { result, generate, events } = await run(method, { continueOnError: false, maxSteps: 1 })
    expect(generate).toHaveBeenCalledOnce()
    expect(result).toMatchObject({ steps: 1, stopReason: 'error' })
    expect(result.toolCalls.map(({ error }) => error)).toEqual([undefined, 'broken', undefined])
    expect(result.messages.slice(1)).toEqual(turn)
    if (method === 'stream') expect(events.slice(-2)).toEqual(['step_end', 'end'])
  })
})

describe.each(['run', 'stream'] as const)('the last allowed step of AgenticLoop.%s()', (method) => {
  it('can give the answer', async () => {
    const { result, events } = await run(method, { maxSteps: 2, strictMaxSteps: true })
    expect(result).toMatchObject({ text: 'done', steps: 2, stopReason: 'stop' })
    expect(events).not.toContain('max_steps')
  })

  it('ends the loop if it calls tools', async () => {
    const { result } = await run(method, { maxSteps: 1 })
    expect(result).toMatchObject({ steps: 1, stopReason: 'max_steps' })
    await expect(run(method, { maxSteps: 1, strictMaxSteps: true })).rejects.toThrow('Max steps')
  })
})

it('gives onStep the whole turn', async () => {
  const { steps } = await run('run', { continueOnError: false })
  expect(steps).toHaveLength(1)
  expect(steps[0]!.messages.slice(1)).toEqual(turn)
})
