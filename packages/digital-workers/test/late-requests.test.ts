/** A request that took too long may still arrive, so its ID must not be lost. */
import { expect, it } from 'vitest'
import { approve } from '../src/approve.js'
import { ask } from '../src/ask.js'
import type { Worker } from '../src/types.js'

const base = { type: 'human', status: 'available' } as const
const over = (id: string, contacts: Worker['contacts']): Worker => ({
  ...base,
  id,
  name: id,
  contacts,
})
const refuses: Worker = {
  ...over('ann', {}),
  dispatch: {
    ask: async () => {
      throw new Error('not used')
    },
    approve: async () => ({ approved: false }),
  },
}

/** Slack never answers, and SMS fails at once */
function host() {
  const ids: unknown[] = []
  const transports = new Map([
    [
      'slack',
      (payload: { metadata: { requestId: string } }) => {
        ids.push(payload.metadata.requestId)
        return new Promise(() => {})
      },
    ],
    [
      'sms',
      async () => {
        // The ID that a service gives its own errors is not the ID of the request
        throw Object.assign(new Error('down'), { requestId: 'req_of_the_service' })
      },
    ],
  ]) as never
  return { ids, options: { transports, timeout: 20 } }
}
const [bob, cat] = [over('bob', { slack: '@bob' }), over('cat', { slack: '@cat' })]

it.each(['any', 'all'] as const)('approve.%s() keeps the ID in approvals', async (verb) => {
  const { ids, options } = host()
  const people = [bob, refuses, over('tim', { sms: '+1' })]
  const result = await approve[verb]('Fix', people, options)
  expect(result.approved).toBe(false)
  expect(result.pending).toBeUndefined()
  expect(result.approvals[0]).toEqual({
    approved: false,
    notes: expect.stringMatching(/^bob \(.*may still arrive/),
    pending: { sent: false, reason: expect.stringMatching(/may still arrive/), requestId: ids[0] },
  })
  // What failed at once does not arrive
  const failed = result.approvals.filter(({ pending }) => /down/.test(pending?.reason ?? ''))
  expect(failed).toHaveLength(verb === 'all' ? 1 : 0)
  for (const { pending } of failed) expect(pending).not.toHaveProperty('requestId')
})

it.each(['any', 'all'] as const)('approve.%s() throws with the IDs of all', async (verb) => {
  const { ids, options } = host()
  const people = [over('tim', { sms: '+1' }), bob, cat]
  const error = await approve[verb]('Fix', people, options).catch((e: unknown) => e)
  expect(error).toBeInstanceOf(Error)
  expect(error).toMatchObject({
    message: expect.stringMatching(/may still arrive/),
    requestId: ids[0],
    approvals: ids.map((requestId) => ({ pending: { requestId } })),
  })
  expect(ids).toHaveLength(2)
})

it.each([
  ['approve', (o: object) => approve('Fix', bob, o)],
  ['ask', (o: object) => ask(bob, 'When?', o)],
  [
    'approve over two channels',
    (o: object) =>
      approve(
        'Fix',
        { ...bob, contacts: { slack: '@b', sms: '+1' } },
        { ...o, via: ['slack', 'sms'] }
      ),
  ],
])('the error of %s has the ID', async (_name, request) => {
  const { ids, options } = host()
  await expect(request(options)).rejects.toMatchObject({ requestId: ids[0] ?? expect.any(String) })
  expect(ids).toHaveLength(1)
})

it('does not take the ID of a service for the ID of a request', async () => {
  const { options } = host()
  const tim = over('tim', { sms: '+1' })
  const error = await approve.all('Fix', [tim, tim], options).catch((e: unknown) => e)
  expect(error).toMatchObject({ message: expect.stringMatching(/down/) })
  expect(error).not.toHaveProperty('requestId')
  expect(error).not.toHaveProperty('approvals')
})
