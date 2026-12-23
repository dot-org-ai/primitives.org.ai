/** Fields of an AIPromise, and the option that decide() returns. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ai, decide } from '../src/index.js'
import { generateObject, streamObject } from '../src/generate.js'

vi.mock('../src/generate.js', () => ({
  generateObject: vi.fn(),
  generateText: vi.fn(),
  streamObject: vi.fn(),
  streamText: vi.fn(),
}))

const answer = (object: unknown) => {
  vi.mocked(generateObject).mockResolvedValue({ object } as never)
  vi.mocked(streamObject).mockImplementation(
    async () =>
      ({
        partialObjectStream: (async function* () {
          yield {}
          yield object
        })(),
      } as never)
  )
}
beforeEach(() => {
  vi.mocked(generateObject).mockReset()
})

it('reads a field of a field', async () => {
  answer({ author: { name: { first: 'Ann' } } })
  const book = ai`a book` as unknown as {
    author: { name: Promise<unknown> & { first: Promise<string> } }
  }
  expect(await book.author.name.first).toBe('Ann')
  expect(await book.author.name).toEqual({ first: 'Ann' })
})

describe('decide', () => {
  const [a, b] = [{ name: 'A' }, { name: 'B' }]
  const choose = () => decide`the best`(a, b)

  it.each([1, '1', ' 1 '])('returns the option with the number %j', async (chosenIndex) => {
    answer({ chosenIndex, reasoning: 'Short' })
    expect(await choose()).toBe(a)
    expect(await choose().stream()).toBe(a)
  })

  it('reads a field of the option, and still asks for the number', async () => {
    answer({ chosenIndex: 2 })
    expect(await choose().name).toBe('B')
    const { schema } = vi.mocked(generateObject).mock.calls[0]![0]
    expect(Object.keys(schema as object)).toEqual(['chosenIndex', 'reasoning'])
  })

  it.each([0, 3, -1, 1.5, NaN, '1.5', '2 or 1', '', 'length', null, undefined])(
    'throws when the model gives %j',
    async (chosenIndex) => {
      answer({ chosenIndex })
      await expect(choose().resolve()).rejects.toThrow(/none of the 2 options/)
      await expect(choose().name.resolve()).rejects.toThrow(/none of the 2 options/)
      await expect(Promise.resolve(choose().stream())).rejects.toThrow(/none of the 2 options/)
    }
  )
})
