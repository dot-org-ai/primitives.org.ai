import { expect, it, vi } from 'vitest'
import { generateObject } from 'ai-functions/generate'
import { approve } from '../src/approve.js'
import { decide } from '../src/decide.js'

vi.mock('ai-functions/generate', () => ({ generateObject: vi.fn() }))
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

it('asks a worker with contacts, over the transports of the caller', async () => {
  const object = { choiceIndex: 0, reasoning: 'Safe', confidence: 0.8 }
  vi.mocked(generateObject).mockResolvedValue({ object } as never)
  const original = await vi.importActual<{ approve: typeof approve }>('../src/approve.js')
  vi.mocked(approve).mockImplementation(original.approve)
  const sent: unknown[] = []
  const transports = new Map([
    [
      'email',
      async (payload: { to: unknown }) => {
        sent.push(payload.to)
        return { success: true, transport: 'email' }
      },
    ],
  ]) as never
  const ann = {
    id: 'ann',
    name: 'Ann',
    type: 'human',
    status: 'available',
    contacts: { email: 'ann@example.com' },
  } as const
  const options = { options: [{ id: 'wait' }, { id: 'roll-back' }] }
  const decision = await decide.withApproval(options, ann, { transports })
  expect(sent).toEqual(['ann@example.com'])
  expect(decision).toMatchObject({ approved: false, pending: { sent: true } })
  expect(decision.choice).toBe(options.options[0])
  await expect(decide.withApproval(options, 'ann')).rejects.toThrow(/no contact/)
})
