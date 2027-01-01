/** What define(name, args) makes of the answer of the model that classifies the function */
import { beforeEach, expect, it, vi } from 'vitest'
import { define, functions } from '../src/index.js'
import { isPendingHumanResult } from '../src/types.js'
import { generateObject } from '../src/generate.js'

vi.mock('../src/generate.js', () => ({
  generateObject: vi.fn(),
  generateText: vi.fn(),
  streamObject: vi.fn(),
  streamText: vi.fn(),
}))

const classified = (analysis: object) =>
  vi
    .mocked(generateObject)
    .mockReset()
    .mockResolvedValueOnce({ object: analysis } as never)
    .mockResolvedValue({ object: { approved: true } } as never)

beforeEach(() => functions.clear())

it.each(['approval', 'human | generative', '', undefined, null, 5])(
  'defines nothing when the model gives the unknown type %j',
  async (type) => {
    classified({ type })
    await expect(define('approveRefund', { amount: 5 })).rejects.toThrow(
      /no known type.*approveRefund/
    )
    expect(functions.has('approveRefund')).toBe(false)
    expect(generateObject).toHaveBeenCalledTimes(1)
  }
)

it.each(['Human', ' human '])('takes %j as human', async (type) => {
  classified({ type, channel: 'email' })
  const approveRefund = await define('approveRefund', { amount: 5 })
  expect(approveRefund.definition).toMatchObject({ type: 'human', channel: 'email' })
  expect(isPendingHumanResult(await approveRefund.call({ amount: 5 }))).toBe(true)
})

it.each([
  ['chat', 'chat'],
  ['phone', 'phone'],
  ['workspace', 'workspace'],
  ['slack', 'workspace'],
  ['custom', 'web'],
  ['toString', 'web'],
  [undefined, 'web'],
])('makes the channel %j to %j', async (channel, expected) => {
  classified({ type: 'human', channel })
  const { definition } = await define('approveRefund', { amount: 5 })
  expect(definition).toMatchObject({ channel: expected })
})

it('offers the channels that exist, and lets no model answer for a person', async () => {
  classified({ type: 'human' })
  await define('approveRefund', { amount: 5 })
  const { schema, system } = vi.mocked(generateObject).mock.calls[0]![0]
  expect(schema).toMatchObject({ channel: 'chat | email | phone | sms | workspace | web' })
  expect(system).toContain('No model may answer for a person')
})
