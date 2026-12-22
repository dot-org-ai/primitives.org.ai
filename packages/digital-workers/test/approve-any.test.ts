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

describe('approve.any', () => {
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
})
