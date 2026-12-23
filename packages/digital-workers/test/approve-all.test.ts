/** approve.all(): somebody who has not answered has not refused. */
import { expect, it } from 'vitest'
import { approve } from '../src/approve.js'
import type { Worker } from '../src/types.js'

const base = { type: 'human', status: 'available' } as const
const answers = (id: string, approved: boolean): Worker => ({
  ...base,
  id,
  name: id,
  contacts: {},
  dispatch: {
    ask: async () => {
      throw new Error('not used')
    },
    approve: async () => ({ approved }),
  },
})
/** Somebody on Slack, who gets the request and answers later */
const waiting: Worker = { ...base, id: 'sue', name: 'Sue', contacts: { slack: '@sue' } }
const transports = new Map([
  ['slack', async () => ({ success: true, transport: 'slack', messageId: 'm1' })],
]) as never

const all = (...targets: Worker[]) => approve.all('Fix', targets, { transports })

it('is pending while nobody refused and somebody has not answered', async () => {
  const result = await all(answers('ann', true), waiting)
  expect(result).toMatchObject({ approved: false, notes: '1 pending' })
  expect(result.pending).toEqual(result.approvals[1]?.pending)
  expect(result.pending?.sent).toBe(true)
})

it('is refused by one refusal, whoever else has not answered', async () => {
  const result = await all(answers('ann', false), waiting)
  expect(result).toMatchObject({ approved: false, notes: '1 rejection(s), 1 pending' })
  expect(result.pending).toBeUndefined()
})

it('is approved when everybody approved', async () => {
  const result = await all(answers('ann', true), answers('bob', true))
  expect(result).toMatchObject({ approved: true, notes: 'All approvers approved' })
  expect(result.pending).toBeUndefined()
})
