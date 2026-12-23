/** An approval at or after its deadline must not count, and nobody is asked after it. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { approve } from '../src/approve.js'
import { createSlackTransport } from '../src/transports/slack.js'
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

/** A worker whose dispatcher runs `answer` */
function workerThat(answer: () => Promise<unknown>) {
  const { asPort, request } = setup()
  asPort.dispatch = { approve: answer } as never
  return (deadline: Date) => request(asPort, deadline)
}
const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

it('turns an error of the worker at or after the deadline into the timeout', async () => {
  const expired = new Error('Request hf_1 expired')
  const late = workerThat(async () => {
    pass(1000)
    throw expired
  })
  await expect(late(inFuture(1000))).rejects.toMatchObject({ ...timedOut, cause: expired })

  const early = workerThat(async () => {
    pass(999)
    throw expired
  })
  await expect(early(inFuture(1000))).rejects.toBe(expired)
  expect(vi.getTimerCount()).toBe(0)
})

it('ends at the deadline when the worker, the role or the channel never answers', async () => {
  const never = () => new Promise<never>(() => {})
  const { ann, send, request } = setup()
  send.mockImplementation(never)
  const role = { $type: 'Role', resolveWorker: never } as unknown as ApproveTarget
  const requests = [
    workerThat(never)(inFuture(1000)),
    request(role, inFuture(1000)),
    request(ann, inFuture(1000)),
  ]
  const results = Promise.allSettled(requests)
  const settled = vi.fn()
  for (const pending of requests) pending.catch(settled)
  await vi.advanceTimersByTimeAsync(999)
  expect(settled).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  for (const result of await results) {
    expect(result).toMatchObject({ status: 'rejected', reason: timedOut })
  }
  expect(vi.getTimerCount()).toBe(0)
})

it.each(['approves', 'fails'])('ignores a worker that %s after the deadline', async (what) => {
  const unhandled = vi.fn((event: Event) => event.preventDefault())
  addEventListener('unhandledrejection', unhandled)
  try {
    const finished = vi.fn()
    const ask = workerThat(async () => {
      await after(5000)
      finished()
      if (what === 'fails') throw new Error('offline')
      return { approved: true }
    })
    const check = expect(ask(inFuture(1000))).rejects.toMatchObject(timedOut)
    await vi.advanceTimersByTimeAsync(1000)
    await check
    await vi.advanceTimersByTimeAsync(5000)
    expect(finished).toHaveBeenCalledOnce()
    vi.useRealTimers()
    await after(20)
    expect(unhandled).not.toHaveBeenCalled()
  } finally {
    removeEventListener('unhandledrejection', unhandled)
  }
})

it('waits for a deadline that is further away than a timer can be, and leaves none', async () => {
  const day = 86_400_000
  const ask = workerThat(async () => {
    await after(20 * day)
    await after(9 * day)
    return { approved: true }
  })
  const pending = ask(inFuture(30 * day))
  await vi.advanceTimersByTimeAsync(29 * day)
  expect((await pending).approved).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
})

it('asks nobody on Slack after the deadline when Slack asks to wait', async () => {
  const { ann } = setup()
  const fetched = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () =>
      Response.json({ ok: false }, { status: 429, headers: { 'Retry-After': '2' } })
    )
  const slack = createSlackTransport({ transport: 'slack', botToken: 'x', signingSecret: 'x' })
  const transports: Transports = new Map([['slack', slack.getHandler()]])
  const options = { via: 'slack', transports } as const
  const failed = expect(
    approve.withDeadline('Deploy', ann, inFuture(1000), options)
  ).rejects.toThrow('2 seconds')
  await vi.advanceTimersByTimeAsync(5000)
  await failed
  expect(fetched).toHaveBeenCalledTimes(1)
  fetched.mockRestore()
})
