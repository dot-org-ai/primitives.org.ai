/** What the templates give when nobody reads a field: `lists` gave the form that it asks the model for */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { generateObject, streamObject } from '../src/generate.js'
import { lists, research } from '../src/index.js'
import { createBatchMap } from '../src/batch-map.js'

vi.mock('../src/generate.js', () => ({ generateObject: vi.fn(), streamObject: vi.fn() }))

let answer: unknown
beforeEach(() => {
  vi.mocked(generateObject).mockReset()
  vi.mocked(generateObject).mockImplementation(async () => ({ object: answer } as never))
})
const inForm = (data: unknown, categories = ['pros', 'cons']) => ({ categories, data })
const value = { pros: ['a', 'b'], cons: [] }

describe('lists without a field', () => {
  it.each([
    ['as asked', inForm(JSON.stringify(value))],
    ['in a code block', inForm(`\`\`\`json\n${JSON.stringify(value)}\n\`\`\``)],
    ['as an object', inForm(value)],
    ['without the form', value],
  ])('are the lists that the model gave %s', async (_, given) => {
    answer = given
    expect(await lists`of React`).toEqual(value)
    expect(await createBatchMap(['x'], (x) => lists`of ${x}`, { immediate: true })).toEqual([value])
  })

  it.each([
    ['no JSON', inForm('pros: a'), 'pros: a'],
    ['no lists', inForm('{"pros":"a"}'), '{"pros":"a"}'],
    ['none of the lists it named', inForm('{}'), '{}'],
    ['nothing', {}, '{}'],
  ])('fail when the model gave %s', async (_, given, shown) => {
    answer = given
    const message = `The model gave no lists in JSON, but: ${shown}`
    await expect(lists`of React`.then((x) => x)).rejects.toThrow(message)
    const map = createBatchMap(['x'], (x) => lists`of ${x}`, { immediate: true })
    await expect(map.resolve()).rejects.toThrow(message)
  })

  it('can be none', async () => {
    answer = inForm('{}', [])
    expect(await lists`of React`).toEqual({})
  })

  it('stream as they grow', async () => {
    const parts = [
      { categories: ['pros'] },
      inForm(''),
      inForm('{"pros":["a'),
      inForm(JSON.stringify(value)),
    ]
    vi.mocked(streamObject).mockResolvedValue({
      partialObjectStream: (async function* () {
        yield* parts
      })(),
    } as never)
    const stream = lists`of React`.stream()
    const seen: unknown[] = []
    for await (const part of stream) seen.push(part)
    expect(seen).toEqual([{ pros: ['a'] }, value])
    expect(await stream.result).toEqual(value)
  })
})

it('gives all lists, also when a field is read after the question', async () => {
  answer = inForm(JSON.stringify(value))
  const promise = lists`of React`
  const all = promise.then((x) => x)
  await vi.waitFor(() => expect(generateObject).toHaveBeenCalled(), {
    interval: 1,
    timeout: 10_000,
  })
  expect(await promise['pros']).toEqual(value.pros)
  expect(await all).toEqual(value)
})

it('gives the fields that are read, also those with the names of the form', async () => {
  answer = { categories: ['x'], data: ['y'] }
  const { categories, data } = lists`of React`
  expect([await categories, await data]).toEqual([['x'], ['y']])
})

it('asks for all fields of research', async () => {
  answer = { summary: 'S', findings: ['F'], sources: ['X'] }
  expect(await research`React`).toEqual(answer)
  const { schema } = vi.mocked(generateObject).mock.calls[0]![0] as { schema: object }
  expect(Object.keys(schema)).toEqual(['summary', 'findings', 'sources'])
})
