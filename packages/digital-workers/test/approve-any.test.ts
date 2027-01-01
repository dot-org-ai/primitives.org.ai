/** approve.any(): any one can approve, so a refusal does not end the others' vote. */
import { describe, expect, it } from 'vitest'
import { approve } from '../src/approve.js'
import type { Worker } from '../src/types.js'

const approver = (id: string, answer: boolean | Error, afterMs = 0): Worker => ({
  id,
  name: id,
  type: 'human',
  status: 'available',
  contacts: {},
  dispatch: {
    ask: async () => {
      throw new Error('not used')
    },
    approve: async () => {
      await new Promise((resolve) => setTimeout(resolve, afterMs))
      if (answer instanceof Error) throw answer
      return { approved: answer }
    },
  },
})

/** Somebody with a contact, but without a transport unless the test has one */
const over = (id: string, contacts: Worker['contacts']): Worker => ({
  id,
  name: id,
  type: 'human',
  status: 'available',
  contacts,
})
const transports = new Map([
  ['slack', async () => ({ success: true, transport: 'slack' })],
]) as never

describe('approve.any', () => {
  it('is pending while somebody can still approve', async () => {
    const [ann, bob] = [approver('ann', false), over('bob', { slack: '@bob' })]
    const sue = over('sue', { email: 'sue@example.com' })
    const result = await approve.any('Fix', [sue, ann, bob], { transports })
    expect(result).toMatchObject({ approved: false, approvedBy: { id: 'bob' } })
    expect(result.pending).toMatchObject({ sent: true, requestId: expect.any(String) })
  })

  it('is refused when only people who could not be reached are left, and names them', async () => {
    const sue = over('sue', { email: 'sue@example.com' })
    const people = [sue, over('tim', {}), approver('ann', false)]
    const result = await approve.any('Fix', people, { transports })
    expect(result).toMatchObject({ approved: false, approvedBy: { id: 'ann' } })
    expect(result.notes).toBe(
      'not reached: tim (No valid channel available to get an approval: there is no contact), sue (no transport is registered for email)'
    )
    expect(result.pending).toBeUndefined()
  })

  it('says that nothing was sent when nobody could be reached', async () => {
    const sue = over('sue', { email: 'sue@example.com' })
    const result = await approve.any('Fix', [sue], { transports })
    expect(result).toMatchObject({ approved: false, pending: { sent: false } })
  })

  it.each([
    ['a refusal', false],
    ['an error', new Error('offline')],
  ] as const)('lets a later approver approve after %s', async (_name, first) => {
    const result = await approve.any('Fix', [approver('ann', first), approver('bob', true, 10)])
    expect(result).toMatchObject({ approved: true, approvedBy: { id: 'bob' } })
  })

  it('returns the first approval without waiting for the others', async () => {
    const never = approver('ann', true, 2 ** 30)
    const result = await approve.any('Fix', [never, approver('bob', true)])
    expect(result.approvedBy?.id).toBe('bob')
  })

  it('refuses when nobody approves', async () => {
    const result = await approve.any('Fix', [
      approver('ann', new Error('offline')),
      approver('bob', false, 10),
      approver('cat', false),
    ])
    expect(result).toMatchObject({ approved: false, approvedBy: { id: 'cat' } })
  })

  it('throws when every request fails, or nobody is asked', async () => {
    await expect(approve.any('Fix', [approver('ann', new Error('offline'))])).rejects.toThrow(
      'offline'
    )
    await expect(approve.any('Fix', [])).rejects.toThrow('at least one approver')
  })

  it('lists every answer and request, so that no request ID is lost', async () => {
    const people = [
      over('bob', { slack: '@bob' }),
      approver('ann', false),
      over('cat', { slack: '@cat' }),
    ]
    const result = await approve.any('Fix', people, { transports })
    expect(result.approvals.map(({ approvedBy }) => approvedBy?.id)).toEqual(['bob', 'ann', 'cat'])
    const ids = result.approvals.flatMap(({ pending }) => pending?.requestId ?? [])
    expect(new Set(ids).size).toBe(2)
    expect(ids[0]).toBe(result.pending?.requestId)

    const approved = await approve.any(
      'Fix',
      [over('bob', { slack: '@bob' }), approver('ann', true, 10)],
      {
        transports,
      }
    )
    expect(approved).toMatchObject({ approved: true, approvals: [{ pending: { sent: true } }, {}] })
  })

  describe('with somebody whose answer is only a default', () => {
    const byDefault = (id: string, approved: boolean, afterMs = 0): Worker => ({
      ...approver(id, approved, afterMs),
      dispatch: {
        ...approver(id, approved).dispatch!,
        approve: async () => ({ approved, byDefault: true }),
      },
    })

    it.each([true, false])('takes a real approval or refusal before the default %s', async (d) => {
      const approved = await approve.any('Fix', [byDefault('bot', d), approver('ann', true, 10)])
      expect(approved).toMatchObject({ approved: true, approvedBy: { id: 'ann' } })
      expect(approved.byDefault).toBeUndefined()

      const refused = await approve.any('Fix', [byDefault('bot', d), approver('ann', false, 10)])
      expect(refused).toMatchObject({ approved: false, approvedBy: { id: 'ann' } })
      expect(refused.byDefault).toBeUndefined()
    })

    it('waits for a person who can still answer', async () => {
      const people = [byDefault('bot', true), over('bob', { slack: '@bob' })]
      const result = await approve.any('Fix', people, { transports })
      expect(result).toMatchObject({ approved: false, pending: { sent: true } })
    })

    it('returns the default when nobody answers', async () => {
      const people = [byDefault('no', false), byDefault('yes', true), over('tim', {})]
      const result = await approve.any('Fix', people)
      expect(result).toMatchObject({ approved: true, byDefault: true })
      expect(result.notes).toMatch(/not reached: tim/)
    })
  })
})
