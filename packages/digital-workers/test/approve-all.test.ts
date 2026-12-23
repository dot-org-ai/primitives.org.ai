/** Somebody who has not answered has not refused. */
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

it('prefers a request that was sent, and names who could not be reached', async () => {
  const tim: Worker = { ...base, id: 'tim', name: 'Tim', contacts: { email: 'tim@example.com' } }
  const result = await all(tim, waiting)
  expect(result.pending).toEqual(result.approvals[1]?.pending)
  expect(result.notes).toBe('1 pending, not reached: Tim (no transport is registered for email)')
  expect((await all(tim)).pending).toMatchObject({ sent: false })
  expect((await all(answers('ann', false), tim)).notes).toBe(
    '1 rejection(s), not reached: Tim (no transport is registered for email)'
  )
})

it('keeps the requests that were sent when somebody else cannot be asked', async () => {
  const tim: Worker = { ...base, id: 'tim', name: 'Tim', contacts: {} }
  const result = await all(tim, waiting, answers('ann', true))
  expect(result).toMatchObject({ approved: false, pending: { sent: true } })
  expect(result.approvals).toHaveLength(3)
  expect(result.approvals[0]).toMatchObject({
    approved: false,
    pending: { sent: false, reason: expect.stringMatching(/no contact/) },
  })
  expect(result.approvals[1]?.pending).toEqual(result.pending)
  expect(result.notes).toMatch(/^1 pending, not reached: Tim \(.*no contact\)$/)

  // Everybody else approved, but Tim did not
  expect(await all(answers('ann', true), tim)).toMatchObject({
    approved: false,
    pending: { sent: false },
  })
})

it('throws when nobody could be asked, or nobody was named', async () => {
  const tim: Worker = { ...base, id: 'tim', name: 'Tim', contacts: {} }
  await expect(all(tim, tim)).rejects.toThrow(/no contact/)
  await expect(all()).rejects.toThrow('at least one approver')
})

it('does not count a default as the rejection of a person', async () => {
  const bot = answers('bot', false)
  bot.dispatch!.approve = async () => ({ approved: false, byDefault: true })
  const result = await all(bot, answers('ann', true))
  expect(result).toMatchObject({ approved: false, byDefault: true, notes: '1 by default' })
  const refused = await all(bot, answers('ann', false))
  expect(refused.notes).toBe('1 rejection(s), 1 by default')
  expect(refused.byDefault).toBeUndefined()
})
