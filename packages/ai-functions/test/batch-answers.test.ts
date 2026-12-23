/** The answers of functions in .map() are the same in a batch as without one */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ai, configure, extract, is, list, write } from '../src/index.js'
import { configureMemoryAdapter } from '../src/batch/memory.js'
import { registerFlexAdapter } from '../src/batch-queue.js'
import type { BatchItem } from '../src/batch-queue.js'
import { generateObject } from '../src/generate.js'

vi.mock('../src/generate.js', () => ({ generateObject: vi.fn(), generateText: vi.fn() }))

let sent: BatchItem[]
let result: unknown
beforeEach(() => {
  sent = []
  const answer = async (item: BatchItem) => (sent.push(item), result)
  configureMemoryAdapter({ handler: answer })
  registerFlexAdapter('openai', {
    submitFlex: async (items: BatchItem[]) =>
      Promise.all(
        items.map(async (item) => ({
          id: item.id,
          status: 'completed' as const,
          result: await answer(item),
        }))
      ),
  } as never)
  vi.mocked(generateObject).mockResolvedValue({ object: { items: ['one'] } } as never)
})
const map = async (callback: (item: string) => unknown) => (await list`numbers`.map(callback))[0]

describe.each(['flex', 'deferred'] as const)('%s', (batchMode) => {
  beforeEach(() => configure({ provider: 'openai', model: 'm', batchMode }))

  it.each([
    [{ answer: 'true' }, true],
    [{ answer: true }, true],
    [{ answer: 'false' }, false],
    [{ is_color: true }, true],
    [true, true],
    ['true', true],
    [' "False".\n', false],
    ['It depends', undefined],
    [{ a: true, b: false }, undefined],
    [null, undefined],
  ])('is: %j gives %j', async (given, value) => {
    result = given
    expect(await map((n) => is`${n} is a color`)).toBe(value)
    expect(sent[0]).toMatchObject({
      schema: { answer: 'true | false' },
      options: { system: 'Answer with true or false.' },
    })
  })

  it.each([
    [{ items: ['a', 'b'] }, ['a', 'b']],
    [['a'], ['a']],
    [{ colors: ['a'] }, ['a']],
    ['```json\n["a"]\n```', ['a']],
    ['{"items":["a"]}', ['a']],
    ['Red and blue', undefined],
    [{ a: ['a'], b: ['b'] }, undefined],
  ])('list: %j gives %j', async (given, value) => {
    result = given
    expect(await map((n) => list`parts of ${n}`)).toEqual(value)
    expect(sent[0]!.schema).toEqual({ items: ['List items'] })
  })

  it('keeps the other answers', async () => {
    result = { items: ['a'] }
    expect(await map((n) => extract`names in ${n}`)).toEqual(['a'])
    result = { result: 'R' }
    expect(await map((n) => ai`${n}`)).toEqual({ result: 'R' })
    result = 'A text'
    expect(await map((n) => write`${n}`)).toBe('A text')
    expect(sent.at(-1)).not.toHaveProperty('schema')
  })
})

it('asks for the fields of the items of a list, without a batch too', async () => {
  configure({ batchMode: 'immediate' })
  await list`numbers`.map((n) => {
    const names = list`${n}` as unknown as Array<{ name: string }>
    void names[0]!.name
  })
  expect(vi.mocked(generateObject).mock.lastCall![0].schema).toEqual({
    items: [{ name: 'The name' }],
  })
})
