/** A question stays open for a reader who comes later. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { Code, Human, type FunctionRef } from 'digital-tools'
import {
  InvocationHandleImpl,
  Service,
  type ClarificationRequest,
  type InvocationEvent,
  type InvocationHandle,
  type InvokeOpts,
} from '../../src/v3/index.js'

const signed = Code({ name: 'work', handler: () => ['draft'], oversight: { mode: 'manual' } })
const task = Human({ name: 'work', rationale: 'physical', expirationPolicy: {} })

function invoke(options?: InvokeOpts, ...cascade: FunctionRef[]): InvocationHandle<unknown> {
  const handle = Service.define({
    $id: 'svc:late',
    name: 'Late',
    promise: 'Wait for a reader',
    audience: 'business',
    archetype: 'transactional-workflow',
    schema: { input: z.string(), output: z.unknown() },
    binding: {
      cascade: cascade.length ? cascade : [signed],
      toolPermissions: [],
      clarificationPolicy: { enabled: false },
    },
  }).invoke('42', options)
  handle.result.catch(() => {})
  return handle
}

/** Read until the next question, and leave as `for await` does */
async function nextQuestion(handle: InvocationHandle<unknown>): Promise<ClarificationRequest> {
  for await (const event of handle.events) {
    if (event.kind === 'clarification-needed') return event.request
  }
  throw new Error('no question')
}

/** What a reader who starts now gets */
function read(handle: InvocationHandle<unknown>) {
  const events: InvocationEvent<unknown>[] = []
  void (async () => {
    for await (const event of handle.events) events.push(event)
  })()
  return events
}
const kinds = (events: InvocationEvent<unknown>[]) => events.map(({ kind }) => kind)

const approve = (handle: InvocationHandle<unknown>, { id }: ClarificationRequest) =>
  handle.clarify({ requestId: id, choice: 'approve' })
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe.each([
  ['a sign-off', signed],
  ['a human step', task],
])('the question of %s', (_, step) => {
  it('waits for a first reader who comes a little later', async () => {
    const handle = invoke({}, step)
    await pass(4_000)
    await approve(handle, await nextQuestion(handle))
    await handle.result
    expect(vi.getTimerCount()).toBe(0)
  })

  it('fails with a clear error if nobody comes', async () => {
    const handle = invoke({ clarificationTimeout: Infinity }, step)
    await pass(5_000)
    await expect(handle.result).rejects.toThrow(/'work'.*nobody read handle\.events for 5 seconds/)
    expect(await handle.events[Symbol.asyncIterator]().next()).toMatchObject({ done: true })
  })
})

it('gives an open question to a reader who connects again', async () => {
  const handle = invoke({ clarificationTimeout: 0 })
  const first = await nextQuestion(handle)
  ;(first.output as string[]).push('changed')
  await pass(60_000)
  const again = await nextQuestion(handle)
  expect(again).toEqual({ ...first, output: ['draft'] })
  await approve(handle, again)
  expect(await handle.result).toEqual(['draft'])
})

it('gives each reader the question once', async () => {
  const handle = invoke()
  const early = read(handle)
  await pass(0)
  const late = read(handle)
  await pass(0)
  expect(kinds(early).filter((kind) => kind === 'clarification-needed')).toHaveLength(1)
  expect(kinds(late)).toEqual(['clarification-needed'])
})

it('does not give a question to a reader who comes after the answer', async () => {
  const next = Code({ name: 'next', handler: () => new Promise((done) => setTimeout(done, 10)) })
  const handle = invoke({}, signed, next)
  const answered = approve(handle, await nextQuestion(handle))
  const events = read(handle)
  await answered
  await pass(10)
  await handle.result
  expect(kinds(events)).not.toContain('clarification-needed')
})

it.each<[string, (handle: InvocationHandle<unknown>) => unknown]>([
  ['the time limit', () => pass(30_000)],
  ['a cancellation', (handle) => handle.cancel()],
])('does not give a question to a reader who comes after %s', async (_, end) => {
  const handle = invoke()
  await nextQuestion(handle)
  await end(handle)
  const events = read(handle)
  await pass(0)
  expect(events).toEqual([])
  expect(vi.getTimerCount()).toBe(0)
})

it('keeps the question open after an answer to another one', async () => {
  const handle = invoke()
  const question = await nextQuestion(handle)
  await handle.clarify({ requestId: 'other', choice: 'approve' })
  expect(await nextQuestion(handle)).toEqual(question)
})

it('does not take an iterator that nobody reads for a reader', async () => {
  const handle = invoke({ clarificationTimeout: 0 })
  handle.events[Symbol.asyncIterator]()
  await pass(5_000)
  await expect(handle.result).rejects.toThrow('nobody read handle.events')
})

it('keeps all events for an iterator that is read later', async () => {
  const handle = invoke()
  const iterator = handle.events[Symbol.asyncIterator]()
  await pass(4_000)
  expect((await iterator.next()).value).toMatchObject({ state: 'ONBOARDING' })
  // It reads now, so the question stays, although the reader has not reached it yet
  await pass(10_000)
  let event = await iterator.next()
  while (event.value.kind !== 'clarification-needed') event = await iterator.next()
  await approve(handle, event.value.request)
  expect(await handle.result).toEqual(['draft'])
})

it('waits five seconds again when the only reader leaves before the question', async () => {
  const slow = Code({ name: 'slow', handler: () => new Promise((done) => setTimeout(done, 1_000)) })
  const handle = invoke({ clarificationTimeout: 0 }, slow, signed)
  const iterator = handle.events[Symbol.asyncIterator]()
  await iterator.next()
  await pass(3_000)
  await iterator.return!()
  await pass(4_999)
  expect(handle.state).toBe('DELIVERING')
  await pass(1)
  expect(handle.state).toBe('FAILED')
})

it('ends with the time limit if that is shorter than the wait for a reader', async () => {
  const handle = invoke({ clarificationTimeout: 1_000 })
  await pass(1_000)
  await expect(handle.result).rejects.toMatchObject({ reason: 'timeout' })
  expect(vi.getTimerCount()).toBe(0)
})

it('takes an answer without a reader', async () => {
  const handle = invoke({}, task)
  await pass(0)
  await handle.clarify({ requestId: `clr:${task.$id}:0`, payload: 'done' })
  expect(await handle.result).toBe('done')
  expect(vi.getTimerCount()).toBe(0)
})

it('keeps a question of a handle without a runtime too', async () => {
  const handle = new InvocationHandleImpl<unknown>('inv_1')
  handle.result.catch(() => {})
  handle.emit({ kind: 'clarification-needed', request: { id: 'q', question: 'Sure?' } })
  expect(await nextQuestion(handle)).toEqual({ id: 'q', question: 'Sure?' })
  await handle.clarify({ requestId: 'q' })
  handle.emit({ kind: 'failed', reason: 'timeout', detail: '' })
  expect(vi.getTimerCount()).toBe(0)
})
