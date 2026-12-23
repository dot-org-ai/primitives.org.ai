/** decide.prioritize() ranks the items that it was given, and no others. */
import { generateObject } from 'ai-functions/generate'
import { expect, it, vi } from 'vitest'
import { decide } from '../src/decide.js'

vi.mock('ai-functions/generate', () => ({ generateObject: vi.fn() }))

const items = [{ id: 'bug' }, { id: 'feature' }]
const rank = (...order: unknown[]) => {
  const prioritized = order.map((index, i) => ({
    index,
    rank: i + 1,
    reasoning: 'Because',
    confidence: 2,
  }))
  vi.mocked(generateObject).mockResolvedValue({ object: { prioritized } } as never)
  return decide.prioritize(items)
}

it('returns the items themselves, in the order of the model', async () => {
  const [first, second] = await rank(1, 0)
  expect(first).toEqual({ choice: items[1], rank: 1, reasoning: 'Because', confidence: 1 })
  expect(first?.choice).toBe(items[1])
  expect(second?.choice).toBe(items[0])
  expect(vi.mocked(generateObject).mock.calls[0]![0].prompt).toContain('0. {"id":"bug"}')
})

it.each<[string, unknown[], RegExp]>([
  ['an item that was not given', [0, 2], /none of the options: 2/],
  ['no number', ['length', 0], /none of the options/],
  ['an item twice', [0, 0], /each item once/],
  ['too few items', [0], /each item once/],
  ['no items', [], /each item once/],
])('throws when the model ranks %s', async (_name, order, error) => {
  await expect(rank(...order)).rejects.toThrow(error)
})

it('throws when the model gives no list', async () => {
  vi.mocked(generateObject).mockResolvedValue({ object: {} } as never)
  await expect(decide.prioritize(items)).rejects.toThrow(/each item once/)
})

it.each([undefined, NaN, 0, -1, 1.5, 3, '1', null])('throws for the rank %j', async (rank) => {
  const prioritized = [
    { index: 0, rank, reasoning: 'Because', confidence: 1 },
    { index: 1, rank: 2, reasoning: 'Because', confidence: 1 },
  ]
  vi.mocked(generateObject).mockResolvedValue({ object: { prioritized } } as never)
  await expect(decide.prioritize(items)).rejects.toThrow(/no valid rank/)
})

it('leaves out a confidence that is no number', async () => {
  const prioritized = [
    { index: 0, rank: 1, reasoning: 'Because', confidence: NaN },
    { index: 1, rank: 1, reasoning: 'Because' },
  ]
  vi.mocked(generateObject).mockResolvedValue({ object: { prioritized } } as never)
  for (const item of await decide.prioritize(items)) expect(item).not.toHaveProperty('confidence')

  const object = { choiceIndex: 0, reasoning: 'Because', confidence: NaN }
  vi.mocked(generateObject).mockResolvedValue({ object } as never)
  expect(await decide({ options: items })).not.toHaveProperty('confidence')
})
