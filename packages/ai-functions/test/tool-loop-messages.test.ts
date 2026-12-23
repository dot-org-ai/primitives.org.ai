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
    ['an object with a code', { code: 7 }, 'The tool failed (code 7)'],
    [
      'a message, a code and a status',
      { message: 'odd', code: 'E1', status: 401 },
      'odd (code E1, status 401)',
    ],
    ['an object with an error text', { error: 'no paper' }, 'no paper'],
    ['an object with an error', { message: '', error: new Error('no ink') }, 'no ink'],
    ['a message that is no text', { message: { code: 7 } }, 'The tool failed without a message'],
    ['an empty object', {}, 'The tool failed without a message'],
    ['a function', () => 'source', 'The tool failed without a message'],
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

describe.each(['run', 'stream'] as const)('what a tool throws in AgenticLoop.%s()', (method) => {
  const secret = 'sk-secret-value'
  const headers = { 'x-api-key': secret }
  const config = { headers }

  /** Everything that the model and the caller get after a tool threw this */
  async function told(thrown: unknown) {
    const execute = async () => {
      throw thrown
    }
    const { result, generate } = await run(method, { tools: [{ ...tools[2]!, execute }] })
    expect(generate).toHaveBeenCalledTimes(2)
    const { error } = result.toolCalls.find(({ name }) => name === 'fail')!
    return { error: error!, all: JSON.stringify([generate.mock.calls, result]) }
  }

  it.each<[string, unknown, string]>([
    ['an object with its request', { status: 401, config }, 'The tool failed (status 401)'],
    [
      'an Error without a message',
      Object.assign(new Error(''), { headers }),
      'The tool failed without a message',
    ],
    [
      'an HTTP error with toJSON()',
      Object.assign(new Error('Unauthorized'), { status: 401, config, toJSON: () => ({ config }) }),
      'Unauthorized (status 401)',
    ],
    [
      'secrets in other fields',
      { message: config, error: config, code: config, status: config },
      'The tool failed without a message',
    ],
    ['a long code', { code: secret.repeat(20), status: 500 }, 'The tool failed (status 500)'],
  ])('leaves out the secrets of %s', async (_, thrown, expected) => {
    const { error, all } = await told(thrown)
    expect(error).toBe(expected)
    expect(all).not.toContain(secret)
  })

  it.each<[string, unknown, string]>([
    [
      'a list',
      Array.from({ length: 50_000 }, (_, id) => ({ id })),
      'The tool failed without a message',
    ],
    ['a text', 'x'.repeat(5_000), 'x'.repeat(1_000)],
    ['a message', new Error('x'.repeat(5_000)), 'x'.repeat(1_000)],
    [
      'a message with a status',
      { message: 'x'.repeat(5_000), status: 500 },
      `${'x'.repeat(987)} (status 500)`,
    ],
  ])('cuts %s that is too long', async (_, thrown, expected) => {
    expect((await told(thrown)).error).toBe(expected)
  })

  it('survives getters that throw', async () => {
    const get = () => {
      throw new Error(secret)
    }
    const thrown = Object.defineProperties(
      {},
      { message: { get }, error: { get }, code: { get }, status: { value: 503 } }
    )
    const revoked = Proxy.revocable({}, {})
    revoked.revoke()
    expect((await told(thrown)).error).toBe('The tool failed (status 503)')
    expect((await told(revoked.proxy)).error).toBe('The tool failed without a message')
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

describe.each(['run', 'stream'] as const)('the names of tools with %s()', (method) => {
  it('gives the model names that providers accept, and reports the own names', async () => {
    const execute = vi.fn(async () => 'found')
    const search = (name: string) => ({
      name,
      description: name,
      parameters: z.object({}),
      execute,
    })
    const generate = vi
      .fn()
      .mockImplementationOnce(async ({ tools }: { tools: Record<string, unknown> }) => ({
        toolCalls: Object.keys(tools).map((name, i) => ({ id: `${i}`, name, arguments: {} })),
        finishReason: 'tool_call',
      }))
      .mockResolvedValue({ text: 'done', finishReason: 'stop' })
    const own = ['web.search', 'web:search', 'plain']
    const { result, steps } = await run(method, { tools: own.map(search) }, { generate })

    const given = Object.keys(generate.mock.calls[0]![0].tools)
    expect(new Set(given).size).toBe(3)
    for (const name of given) expect(name).toMatch(/^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/)
    expect(execute).toHaveBeenCalledTimes(3)
    expect(result.toolCalls.map(({ name }) => name)).toEqual(own)
    expect(result.toolResults.map(({ toolName }) => toolName)).toEqual(own)
    if (method === 'run') expect(steps[0]!.toolCalls.map(({ name }) => name)).toEqual(own)
    // The conversation has the names that the model used
    const next = generate.mock.calls[1]![0].messages as Message[]
    expect(next[1]!.tool_calls!.map(({ name }) => name)).toEqual(given)
  })
})
