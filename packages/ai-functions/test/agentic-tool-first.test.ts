/** An agent uses its tools before its result counts, so that it cannot make the result up */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { generateObject } from '../src/generate.js'
import { defineFunction } from '../src/index.js'

vi.mock('../src/generate.js', async (original) => ({
  ...(await original<object>()),
  generateObject: vi.fn(),
}))

const handler = vi.fn()
const agent = (maxIterations = 10) =>
  defineFunction({
    type: 'agentic',
    name: 'weather',
    args: {},
    returnType: { degrees: 'The temperature (number)' },
    instructions: 'Find it',
    tools: [{ name: 'look', description: 'Look', parameters: {}, handler }],
    maxIterations,
  })
/** The schema asks for all fields each time, so a model fills in a result with every tool call */
const step = (name: unknown, finalResult: unknown = { degrees: 99 }, args = '{}') =>
  ({ object: { thinking: '', toolCall: { name, arguments: args }, finalResult } } as never)
const answers = (...steps: never[]) =>
  steps.forEach((each) => vi.mocked(generateObject).mockResolvedValueOnce(each))
const prompts = () => vi.mocked(generateObject).mock.calls.map(([{ prompt }]) => prompt)

beforeEach(() => {
  vi.mocked(generateObject).mockReset()
  handler.mockReset().mockResolvedValue({ degrees: 21 })
})

it('runs the tool, and takes only the result that comes without one', async () => {
  answers(step('look', { degrees: 99 }, '{"city":"Rome"}'), step('done', { degrees: 21 }))
  expect(await agent().call({})).toEqual({ degrees: 21 })
  expect(handler.mock.calls).toEqual([[{ city: 'Rome' }]])
  expect(prompts()[1]).toContain('"result":{"degrees":21}')
  expect(vi.mocked(generateObject).mock.calls[0]![0].system).toContain('finalResult')
})

it('tells the model that a tool does not exist, or that its arguments are no JSON', async () => {
  answers(step('guess'), step('look', undefined, '{"city'), step('done', { degrees: 1 }))
  expect(await agent().call({})).toEqual({ degrees: 1 })
  expect(handler).not.toHaveBeenCalled()
  expect(prompts()[1]).toContain('Tool not found: guess. Call \\"done\\" to finish.')
  expect(prompts()[2]).toContain('Invalid tool arguments')
})

it('fails with the error of the tool', async () => {
  handler.mockRejectedValue(new Error('station offline'))
  answers(step('look'), step('done'))
  await expect(agent().call({})).rejects.toThrow('station offline')
  expect(generateObject).toHaveBeenCalledTimes(1)
})

describe('the last step', () => {
  it('says so to the model, and takes its result', async () => {
    answers(step('look'), step('done', { degrees: 21 }))
    expect(await agent(2).call({})).toEqual({ degrees: 21 })
    expect(prompts()[0]).not.toContain('last step')
    expect(prompts()[1]).toContain('last step')
  })

  it.each(['look', 'guess'])(
    'throws when it asks for %s, which nobody would read',
    async (name) => {
      answers(step('look'), step(name))
      await expect(agent(2).call({})).rejects.toThrow('exceeded maximum iterations (2)')
      expect(handler).toHaveBeenCalledTimes(1)
    }
  )
})

it.each([
  ['done', { degrees: 21 }],
  ['Done', { degrees: 21 }],
  ['none', { degrees: 21 }],
  ['', { degrees: 21 }],
  [null, 0],
  [undefined, false],
])('asks for no tool with the name %j', async (name, result) => {
  answers(step(name, result))
  expect(await agent().call({})).toEqual(result)
})

it('takes a result without a tool call at all', async () => {
  answers({ object: { finalResult: 'sunny' } } as never)
  expect(await agent().call({})).toBe('sunny')
})

it.each(['', 'none'])('goes on without a tool call and a result, %j', async (name) => {
  answers(step(name, null), step('done', 'sunny'))
  expect(await agent().call({})).toBe('sunny')
})

it('runs a tool that is called none', async () => {
  const run = vi.fn(async () => 'ran')
  answers(step('none'), step('done', 'ok'))
  const fn = defineFunction({
    type: 'agentic',
    name: 'f',
    args: {},
    instructions: 'x',
    tools: [{ name: 'none', description: '', parameters: {}, handler: run }],
  })
  expect(await fn.call({})).toBe('ok')
  expect(run).toHaveBeenCalledTimes(1)
})

describe('without tools', () => {
  const alone = (maxIterations = 3) =>
    defineFunction({ type: 'agentic', name: 'f', args: {}, instructions: 'x', maxIterations })

  it.each(['N/A', 'finish', 'look'])('takes the result with the tool name %s', async (name) => {
    answers(step(name, 'sunny'))
    expect(await alone().call({})).toBe('sunny')
  })

  it('goes on without a result', async () => {
    answers(step('finish', null), step('finish', 'sunny'))
    expect(await alone().call({})).toBe('sunny')
    expect(prompts()[1]).toContain('Tool not found: finish. Call')
  })
})

describe('spaces around the name of a tool', () => {
  const run = async (names: string[], asked: string) => {
    const ran: string[] = []
    answers(step(asked), step('done', 'ok'))
    const tools = names.map((name) => ({
      name,
      description: '',
      parameters: {},
      handler: async () => void ran.push(name),
    }))
    const fn = defineFunction({ type: 'agentic', name: 'f', args: {}, instructions: 'x', tools })
    expect(await fn.call({})).toBe('ok')
    return ran
  }

  it.each([
    [['look '], 'look '],
    [['look', 'look '], 'look '],
    [['look ', 'look'], 'look'],
    [['none '], 'none '],
    [['done '], 'done '],
  ])('of %j, runs %j', async (names, asked) => {
    expect(await run(names, asked)).toEqual([asked])
  })

  it('do not matter when no tool has that very name', async () => {
    expect(await run(['look'], ' look\n')).toEqual(['look'])
    expect(await run(['look '], 'look')).toEqual(['look '])
  })
})
