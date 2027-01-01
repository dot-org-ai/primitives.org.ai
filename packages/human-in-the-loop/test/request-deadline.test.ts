/** A response at or after the deadline must not decide a request. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { approve } from 'digital-workers'
import { Human, InMemoryHumanStore, EnhancedInMemoryStore } from '../src/index.js'
import { LifecycleStoreMemory } from '../src/lifecycle-store-memory.js'
import { personAsWorker } from '../src/person-worker.js'
import type { HumanRequest, HumanStore } from '../src/types.js'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

const input = {
  type: 'approval',
  status: 'pending',
  title: 'Pay',
  description: 'Pay invoice 7',
  input: {},
  priority: 'normal',
  timeout: 1000,
} as const

/** A store from a host, which checks nothing itself */
class PlainStore extends InMemoryHumanStore {
  override complete<T extends HumanRequest>(id: string, response: T['response']): Promise<T> {
    return this.update<T>(id, { status: 'completed', response } as Partial<T>)
  }
}

const stores: Array<[string, () => HumanStore]> = [
  ['InMemoryHumanStore', () => new InMemoryHumanStore()],
  ['the enhanced store', () => new EnhancedInMemoryStore({ checkExpirationInterval: 0 })],
  ['a store that checks nothing', () => new PlainStore()],
]

describe.each(stores)('HumanManager with %s', (_name, create) => {
  it('refuses a decision at the deadline', async () => {
    const store = create()
    const human = Human({ store })
    const { id } = await store.create(input)
    vi.setSystemTime(Date.now() + 1000)
    await expect(human.completeRequest(id, { approved: true })).rejects.toThrow(/timed out/)
    await expect(human.rejectRequest(id, 'No')).rejects.toThrow(/timed out/)
    expect((await store.get(id))?.status).not.toBe('completed')
    expect(await store.get(id)).not.toHaveProperty('response')
  })

  it('accepts a decision before the deadline, or without one', async () => {
    const store = create()
    const human = Human({ store })
    const timed = await store.create(input)
    const { timeout: _timeout, ...untimed } = input
    const open = await store.create({ ...untimed, timeout: 0 })
    vi.setSystemTime(Date.now() + 999)
    expect((await human.completeRequest(timed.id, { approved: true })).status).toBe('completed')
    vi.setSystemTime(Date.now() + 1e9)
    expect((await human.completeRequest(open.id, { approved: true })).status).toBe('completed')
  })

  it.each(['completed', 'rejected', 'cancelled', 'timeout'] as const)(
    'refuses a decision on a %s request',
    async (status) => {
      const store = create()
      const human = Human({ store })
      const { id } = await store.create({ ...input, status })
      await expect(human.completeRequest(id, { approved: true })).rejects.toThrow(
        `Request ${id} is already ${status}`
      )
    }
  )

  it('gives the person it escalates to the same time again', async () => {
    const store = create()
    const human = Human({ store })
    const { id } = await store.create(input)
    vi.setSystemTime(Date.now() + 1000)
    await human.escalateRequest(id, 'lead')
    vi.setSystemTime(Date.now() + 999)
    expect((await human.completeRequest(id, { approved: true })).status).toBe('completed')

    const late = await store.create(input)
    await human.escalateRequest(late.id, 'lead')
    vi.setSystemTime(Date.now() + 1000)
    await expect(human.completeRequest(late.id, { approved: true })).rejects.toThrow(/timed out/)
  })
})

it('starts the timeout again at every escalation', async () => {
  // A store from the host that keeps the first time
  class KeepsFirst extends InMemoryHumanStore {
    override async escalate(id: string, to: string): Promise<HumanRequest> {
      const { escalatedAt } = (await this.get(id))!
      const request = await super.escalate(id, to)
      return this.update(id, { escalatedAt: escalatedAt ?? request.escalatedAt! })
    }
  }
  const store = new KeepsFirst()
  const human = Human({ store })
  const { id } = await store.create(input)
  await human.escalateRequest(id, 'lead')
  vi.setSystemTime(Date.now() + 1000)
  await human.escalateRequest(id, 'director')
  vi.setSystemTime(Date.now() + 999)
  expect((await human.completeRequest(id, { approved: true })).status).toBe('completed')
})

describe.each(stores.slice(0, 2))('%s on its own', (_name, create) => {
  it('refuses a decision at the deadline', async () => {
    const store = create()
    const { id } = await store.create(input)
    vi.setSystemTime(Date.now() + 1000)
    await expect(store.complete(id, { approved: true })).rejects.toThrow(/timed out/)
    await expect(store.reject(id, 'No')).rejects.toThrow(/timed out/)
  })
})

describe('personAsWorker', () => {
  const setup = (answerAfter: number) => {
    const store = new LifecycleStoreMemory()
    const wait = () => vi.setSystemTime(Date.now() + answerAfter)
    const worker = personAsWorker(
      { id: 'ann', name: 'Ann' },
      {
        store,
        slaMs: 500,
        resolve: async () => (wait(), 'yes'),
        approveResolver: async () => (wait(), { approved: true }),
      }
    )
    return { store, worker: worker.dispatch! }
  }

  it('refuses an answer at the timeout of the call', async () => {
    const { store, worker } = setup(1000)
    await expect(worker.approve!({ request: 'Pay', timeout: 1000 })).rejects.toThrow(/expired/)
    await expect(worker.ask({ question: 'Pay?', timeout: 1000 })).rejects.toThrow(/expired/)
    for (const item of await store.list()) {
      expect(item.status).toBe('timeout')
      expect(item).not.toHaveProperty('resolution')
    }
  })

  it.each(['the answer', 'create', 'update', 'complete'] as const)(
    'gives approve.withDeadline() a TimeoutError when %s is late',
    async (slow) => {
      const store = new LifecycleStoreMemory()
      const late = () => vi.setSystemTime(Date.now() + 1000)
      if (slow !== 'the answer') {
        const run = store[slow].bind(store) as (...args: unknown[]) => Promise<unknown>
        store[slow] = (async (...args: unknown[]) => {
          // The time passes before complete() checks it, and after the others have written
          if (slow === 'complete') late()
          const item = await run(...args)
          if (slow !== 'complete') late()
          return item
        }) as never
      }
      const approveResolver = async () => {
        if (slow === 'the answer') late()
        return { approved: true }
      }
      const ann = personAsWorker(
        { id: 'ann', name: 'Ann' },
        { store, resolve: async () => 'yes', approveResolver }
      )
      const deadline = new Date(Date.now() + 1000)
      await expect(approve.withDeadline('Pay', ann, deadline)).rejects.toMatchObject({
        name: 'TimeoutError',
        cause: { message: expect.stringMatching(/expired/) },
      })
      for (const item of await store.list()) expect(item).not.toHaveProperty('resolution')
    }
  )

  it('accepts an answer before the timeout, or after a missed SLA', async () => {
    const { worker } = setup(999)
    expect((await worker.approve!({ request: 'Pay', timeout: 1000 })).approved).toBe(true)
    // slaMs is a target for the queue, not a deadline
    expect((await worker.approve!({ request: 'Pay' })).approved).toBe(true)
  })

  it('takes a timeout of 0 as no limit', async () => {
    const { store, worker } = setup(1e9)
    expect((await worker.approve!({ request: 'Pay', timeout: 0 })).approved).toBe(true)
    expect((await worker.ask({ question: 'Pay?', timeout: 0 })).answer).toBe('yes')
    for (const item of await store.list()) {
      expect(item).not.toHaveProperty('expiresAt')
      expect(item.slaDeadline!.getTime() - item.createdAt.getTime()).toBe(500)
    }
  })

  it('sends no message when the timeout passes while the store saves the request', async () => {
    const store = new LifecycleStoreMemory()
    const create = store.create.bind(store)
    store.create = async (item) => {
      const created = await create(item)
      vi.setSystemTime(Date.now() + 1000)
      return created
    }
    const deliver = vi.fn()
    const answer = vi.fn()
    const { dispatch } = personAsWorker(
      { id: 'ann', name: 'Ann' },
      { store, channelAdapter: { deliver } as never, resolve: answer, approveResolver: answer }
    )
    await expect(dispatch!.approve!({ request: 'Pay', timeout: 1000 })).rejects.toThrow(/expired/)
    await expect(dispatch!.ask({ question: 'Pay?', timeout: 1000 })).rejects.toThrow(/expired/)
    expect(deliver).not.toHaveBeenCalled()
    expect(answer).not.toHaveBeenCalled()
    for (const { status } of await store.list()) expect(status).toBe('timeout')
  })

  it('refuses a late channel response with an earlier date', async () => {
    const store = new LifecycleStoreMemory()
    const now = new Date()
    await store.create({
      id: 'hf_1',
      kind: 'approve',
      status: 'claimed',
      priority: 'normal',
      title: 'Pay',
      artifact: { kind: 'Invoice', id: '7' },
      assignee: 'ann',
      createdAt: now,
      updatedAt: now,
      slaDeadline: new Date(now.getTime() + 1000),
      expiresAt: new Date(now.getTime() + 1000),
    })
    vi.setSystemTime(now.getTime() + 1000)
    await expect(
      store.complete('hf_1', { verb: 'approve', resolvedBy: 'ann', resolvedAt: now })
    ).rejects.toThrow(/expired/)
  })
})
