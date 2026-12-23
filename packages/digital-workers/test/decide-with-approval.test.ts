import { expect, it, vi } from 'vitest'
import { generateObject } from 'ai-functions'
import { approve } from '../src/approve.js'
import { decide } from '../src/decide.js'

vi.mock('ai-functions', () => ({ generateObject: vi.fn() }))
vi.mock('../src/approve.js', () => ({ approve: vi.fn() }))

it('says that the approver has not answered yet', async () => {
  const object = { choiceIndex: 1, reasoning: 'Fast', confidence: 0.8, alternatives: [] }
  vi.mocked(generateObject).mockResolvedValue({ object } as never)
  const pending = { sent: true, requestId: 'apr_1' }
  const approvedBy = { id: 'ann' }
  vi.mocked(approve).mockResolvedValue({ approved: false, approvedBy, pending })

  const decision = await decide.withApproval({ options: ['Wait', 'Roll back'] }, 'ann')
  expect(decision).toMatchObject({ choice: 'Roll back', approved: false, pending })
  expect(decision.approvedBy).toBeUndefined()
})
