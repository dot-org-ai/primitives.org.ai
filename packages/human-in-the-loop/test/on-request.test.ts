/** `onRequest` tells the application about a request, so that it can tell the assignee. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Human, InMemoryHumanStore } from '../src/index.js'
import type { HumanManager } from '../src/index.js'
import type { HumanOptions, HumanRequest } from '../src/types.js'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const base = { title: 'Pay', assignee: 'ann@example.com' }
const calls: Array<[string, (human: HumanManager, timeout?: number) => Promise<unknown>]> = [
  [
    'approval',
    (human, timeout = 0) =>
      human.approve({ ...base, description: 'Pay 7', subject: 'Invoice', input: {}, timeout }),
  ],
  ['question', (human) => human.ask({ ...base, question: 'When?' })],
  ['task', (human) => human.do({ ...base, instructions: 'Pay it', input: {} })],
  ['decision', (human) => human.decide({ ...base, options: ['now', 'later'] })],
  ['review', (human) => human.review({ ...base, content: 'Text' })],
]
const approve = calls[0]![1]

/** A manager with this callback, and everything it was called with */
function setup(onRequest?: HumanOptions['onRequest']) {
  const store = new InMemoryHumanStore()
  const human = Human({ store, ...(onRequest && { onRequest }) })
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
  return { store, human, logged, warned }
}

it.each(calls)('is called once with the stored %s', async (type, call) => {
  const onRequest = vi.fn(async (_request: HumanRequest) => {})
  const { store, human } = setup(onRequest)
  const answer = call(human)
  await vi.advanceTimersByTimeAsync(5000)
  const [request] = await store.list()
  expect(onRequest).toHaveBeenCalledExactlyOnceWith(request)
  expect(request).toMatchObject({ type, status: 'pending', assignee: 'ann@example.com' })
  await human.completeRequest(request!.id, 'yes' as never)
  await vi.advanceTimersByTimeAsync(1000)
  expect(await answer).toBe('yes')
  expect(onRequest).toHaveBeenCalledOnce()
})

it('says nothing without the callback', async () => {
  const { store, human, logged, warned } = setup()
  const answer = approve(human)
  await vi.advanceTimersByTimeAsync(1000)
  await human.completeRequest((await store.list())[0]!.id, { approved: true })
  await vi.advanceTimersByTimeAsync(1000)
  expect(await answer).toEqual({ approved: true })
  expect(logged).not.toHaveBeenCalled()
  expect(warned).not.toHaveBeenCalled()
})

it('does not wait for the callback, and cannot be changed by it', async () => {
  const { store, human } = setup((request) => {
    request.title = 'Changed'
    return new Promise(() => {})
  })
  const answer = approve(human)
  await vi.advanceTimersByTimeAsync(1000)
  const [request] = await store.list()
  expect(request!.title).toBe('Pay')
  await human.completeRequest(request!.id, { approved: true })
  await vi.advanceTimersByTimeAsync(1000)
  expect(await answer).toEqual({ approved: true })
})

const down = new Error('Slack is down')
it.each<[string, HumanOptions['onRequest']]>([
  [
    'throws',
    () => {
      throw down
    },
  ],
  ['rejects', () => Promise.reject(down)],
])('keeps the request when the callback %s, and reports the error', async (_how, onRequest) => {
  const { store, human, logged } = setup(onRequest)
  const answer = approve(human)
  await vi.advanceTimersByTimeAsync(1000)
  const [request] = await store.list()
  expect(request!.status).toBe('pending')
  expect(logged).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(request!.id), down)
  // Somebody can still find the request in the queue
  await human.completeRequest(request!.id, { approved: true })
  await vi.advanceTimersByTimeAsync(1000)
  expect(await answer).toEqual({ approved: true })
})

it('gives the error of the callback as the cause when nobody answers', async () => {
  const failed = expect(approve(setup(() => Promise.reject(down)).human, 3000)).rejects
  await Promise.all([
    failed.toMatchObject({ message: expect.stringMatching(/timed out/), cause: down }),
    vi.advanceTimersByTimeAsync(5000),
  ])
  const quiet = expect(approve(setup(() => {}).human, 3000)).rejects
  await Promise.all([quiet.not.toHaveProperty('cause'), vi.advanceTimersByTimeAsync(5000)])
})
