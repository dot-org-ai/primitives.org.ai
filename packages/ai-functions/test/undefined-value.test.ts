/** A value that is undefined is no text, in every function that takes a template */
import { beforeEach, expect, it, vi } from 'vitest'
import { ai, configure, decide, is, list, parseTemplate, summarize, write } from '../src/index.js'
import { generateObject, generateText } from '../src/generate.js'

vi.mock('../src/generate.js', () => ({ generateObject: vi.fn(), generateText: vi.fn() }))

let prompts: string[]
beforeEach(() => {
  prompts = []
  configure({ provider: 'openai', model: 'm', batchMode: 'immediate' })
  vi.mocked(generateObject).mockImplementation(async ({ prompt }) => {
    prompts.push(prompt!)
    return { object: { items: ['one'], answer: 'true', chosenIndex: 1, title: 'Dune' } } as never
  })
  vi.mocked(generateText).mockImplementation(async ({ prompt }) => {
    prompts.push(prompt!)
    return { text: 'T' } as never
  })
})
const title = () => (ai`a book` as unknown as { title: string }).title

it.each([
  ['ai', ai],
  ['write', write],
  ['summarize', summarize],
  ['is', is],
  ['list', list],
] as const)('%s leaves it out', async (_name, call) => {
  await call`a ${undefined} b`
  expect(prompts[0]).toContain('a  b')
  await call`a ${undefined} b ${title()}`
  expect(prompts.at(-1)).toContain('a  b Dune')
  await call`a ${Promise.resolve(undefined)} b`
  expect(prompts.at(-1)).toContain('a  b')
  await list`x`.map(() => call`a ${undefined} b`)
  expect(prompts.at(-1)).toContain('a  b')
  expect(prompts.join()).not.toContain('undefined')
})

it('is the same in parseTemplate and decide', async () => {
  expect(parseTemplate`a ${undefined} b`).toBe('a  b')
  await decide`a ${undefined} b`('x', 'y')
  expect(prompts[0]).toContain('based on: a  b')
})

it('keeps null, and the text "undefined"', async () => {
  await ai`a ${null} ${'undefined'}`
  expect(prompts).toEqual(['a null undefined'])
})

it('still refuses a field that the other answer does not have', async () => {
  const { missing } = ai`a book` as unknown as { missing: string }
  await expect(ai`a ${missing}`.resolve()).rejects.toThrow(/no "missing"/)
  expect(prompts).toEqual(['a book'])
})
