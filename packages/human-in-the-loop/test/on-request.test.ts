/** `onRequest` tells the application about a request, so that it can tell the assignee. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

describe('what the callback gets', () => {
  /** What the callback got for an approval of `input`, and what is stored */
  async function announce(input: unknown, change: (got: never) => void = () => {}) {
    let got: unknown
    const { store, human, logged } = setup((request) => {
      got = request.input
      change(request.input as never)
    })
    const answer = human.approve({ ...base, description: 'Pay 7', subject: 'Invoice', input })
    await vi.advanceTimersByTimeAsync(1000)
    const [request] = await store.list()
    expect(logged).not.toHaveBeenCalled()
    await human.completeRequest(request!.id, { approved: true })
    await vi.advanceTimersByTimeAsync(1000)
    await answer
    return { got: got as never, stored: request!.input as never }
  }

  it('is a copy at every level', async () => {
    const create = () => ({
      amount: 7,
      lines: [{ price: 7 }],
      due: new Date(0),
      tags: new Set([{ name: 'a' }]),
      notes: new Map([['n', { text: 'a' }]]),
    })
    const { stored } = await announce(create(), (got: ReturnType<typeof create>) => {
      expect(got).toEqual(create())
      got.amount = 7000
      got.lines[0]!.price = 7000
      got.lines.push({ price: 1 })
      got.due.setTime(1)
      for (const tag of got.tags) tag.name = 'b'
      got.notes.get('n')!.text = 'b'
    })
    expect(stored).toEqual(create())
  })

  it('shares functions and instances of classes, and copies what is around them', async () => {
    class Money {
      constructor(public cents: number) {}
      format = () => `${this.cents} cents`
    }
    const send = () => {}
    const input = { price: new Money(7), send, nested: { send, amount: 7 } }
    const { stored } = await announce(input, (got: typeof input) => {
      expect(got.price).toBe(input.price)
      expect(got.price.format()).toBe('7 cents')
      expect(got.nested.send).toBe(send)
      got.nested.amount = 7000
    })
    expect(stored).toMatchObject({ nested: { amount: 7 } })
  })

  it('is a copy when the store returns an instance of a class', async () => {
    class Row {
      constructor(request: HumanRequest) {
        Object.assign(this, request)
      }
    }
    class RowStore extends InMemoryHumanStore {
      override create: InMemoryHumanStore['create'] = async (request) =>
        new Row(await super.create(request)) as never
    }
    const store = new RowStore()
    let created: HumanRequest | undefined
    const create = store.create
    store.create = async (request) => (created = (await create(request)) as never) as never
    const human = Human({
      store,
      onRequest: (request) => {
        request.title = 'Changed'
        ;(request.input as { amount: number }).amount = 7000
      },
    })
    const input = { amount: 7 }
    const answer = human.approve({ ...base, description: 'Pay 7', subject: 'Invoice', input })
    await vi.advanceTimersByTimeAsync(1000)
    expect(created).toMatchObject({ title: 'Pay', input: { amount: 7 } })
    await human.completeRequest(created!.id, { approved: true })
    await vi.advanceTimersByTimeAsync(1000)
    await answer
  })

  it('is a copy of a very deep input', async () => {
    let input: { inner?: unknown } = {}
    for (let i = 0; i < 100_000; i++) input = { inner: i % 2 ? [input] : new Map([[i, input]]) }
    const { got } = await announce(input)
    // Vitest itself cannot compare values this deep
    expect(Object.keys(got)).toEqual(['inner'])
    expect(got === input).toBe(false)
  })

  it('keeps circular and repeated references', async () => {
    const line = { price: 7 }
    const input = { lines: [line, line], send: () => {}, self: null as unknown }
    input.self = input
    const { got } = await announce(input)
    expect(got).not.toBe(input)
    expect((got as typeof input).self).toBe(got)
    expect((got as typeof input).lines[0]).toBe((got as typeof input).lines[1])
  })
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
