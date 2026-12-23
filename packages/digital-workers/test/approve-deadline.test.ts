/** An approval at or after its deadline must not count, and nobody is asked after it. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { approve } from '../src/approve.js'
import type { ApproveTarget, Worker, WorkerApproveInput } from '../src/types.js'
import type { Transports } from '../src/transports.js'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const inFuture = (ms: number) => new Date(Date.now() + ms)
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms)
const timedOut = { name: 'TimeoutError', message: expect.stringMatching(/deadline/) }

/** A person who can be asked through the Worker port, or else on Slack */
function setup(answerAfter = 0) {
  const decide = vi.fn(async (_input: WorkerApproveInput) => {
    pass(answerAfter)
    return { approved: true }
  })
  const send = vi.fn(async (_payload: { timeout?: number }) => ({
    success: true,
    transport: 'slack' as const,
  }))
  const ann: Worker = {
    id: 'ann',
    name: 'Ann',
    type: 'human',
    status: 'available',
    contacts: { slack: { channel: '#ops' } },
  }
  const asPort: Worker = { ...ann, dispatch: { approve: decide } as never }
  const transports: Transports = new Map([['slack', send]]) as never
  /** A role whose filler takes some time to find */
  const role = (worker: Worker, takes: number) =>
    ({
      $type: 'Role',
      resolveWorker: async () => {
        pass(takes)
        return worker
      },
    } as unknown as ApproveTarget)
  const request = (target: ApproveTarget, deadline: Date) =>
    approve.withDeadline('Deploy', target, deadline, { via: 'slack', transports } as never)
  return { ann, asPort, decide, send, role, request }
}

it.each([0, -1, -1e9])('times out at once with a deadline %d ms from now', async (ms) => {
  const { ann, asPort, decide, send, request } = setup()
  const resolveWorker = vi.fn()
  const role = { $type: 'Role', resolveWorker } as unknown as ApproveTarget
  for (const target of [ann, asPort, role]) {
    await expect(request(target, inFuture(ms))).rejects.toMatchObject(timedOut)
  }
  expect(decide).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
  expect(resolveWorker).not.toHaveBeenCalled()
})

it('asks nobody when the deadline passes while the role is resolved', async () => {
  const { ann, asPort, decide, send, role, request } = setup()
  for (const worker of [ann, asPort]) {
    await expect(request(role(worker, 1000), inFuture(1000))).rejects.toMatchObject(timedOut)
  }
  expect(decide).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

it('gives the worker the time that is left', async () => {
  const { ann, asPort, decide, send, role, request } = setup()
  expect(await request(role(asPort, 400), inFuture(1000))).toMatchObject({ approved: true })
  expect(decide.mock.calls[0]![0].timeout).toBe(600)
  await request(role(ann, 400), inFuture(1000))
  expect(send.mock.calls[0]![0].timeout).toBe(600)
})

it('does not count an approval at the deadline, also from a worker that ignores it', async () => {
  const late = setup(1000)
  await expect(late.request(late.asPort, inFuture(1000))).rejects.toMatchObject(timedOut)
  const inTime = setup(999)
  expect((await inTime.request(inTime.asPort, inFuture(1000))).approved).toBe(true)
})

it('refuses an invalid date', async () => {
  const { asPort, decide, request } = setup()
  await expect(request(asPort, new Date('soon'))).rejects.toThrow(/deadline.*valid/)
  expect(decide).not.toHaveBeenCalled()
})
