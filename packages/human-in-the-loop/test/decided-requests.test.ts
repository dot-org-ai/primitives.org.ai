/** Escalation must not reopen a decided request, and only the person who is asked may answer. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Human, InMemoryHumanStore, EnhancedInMemoryStore } from '../src/index.js'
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
  assignee: 'ann',
} as const

/** A store from a host, which checks nothing and knows no options */
class PlainStore extends InMemoryHumanStore {
  override complete<T extends HumanRequest>(id: string, response: T['response']): Promise<T> {
    return this.update<T>(id, {
      status: 'completed',
      response,
      completedAt: new Date(),
    } as Partial<T>)
  }
  override reject(id: string, rejectionReason: string): Promise<HumanRequest> {
    return this.update(id, { status: 'rejected', rejectionReason, completedAt: new Date() })
  }
  override escalate(id: string, assignee: string): Promise<HumanRequest> {
    return this.update(id, { status: 'escalated', assignee })
  }
}

const stores: Array<[string, () => HumanStore]> = [
  ['InMemoryHumanStore', () => new InMemoryHumanStore()],
  ['the enhanced store', () => new EnhancedInMemoryStore({ checkExpirationInterval: 0 })],
  ['a store that checks nothing', () => new PlainStore()],
]

describe.each(stores)('escalateRequest with %s', (_name, create) => {
  it.each(['completed', 'rejected', 'cancelled'] as const)(
    'refuses a %s request',
    async (status) => {
      const store = create()
      const { id } = await store.create({ ...input, status })
      await expect(Human({ store }).escalateRequest(id, 'lead')).rejects.toThrow(
        `Request ${id} is already ${status}`
      )
      expect(await store.get(id)).toMatchObject({ status, assignee: 'ann' })
    }
  )

  it('escalates a request that has only timed out', async () => {
    const store = create()
    const human = Human({ store })
    const marked = await store.create({ ...input, status: 'timeout', timeout: 1000 })
    const passed = await store.create({ ...input, timeout: 1000 })
    vi.setSystemTime(Date.now() + 5000)
    for (const { id } of [marked, passed]) {
      expect((await human.escalateRequest(id, 'lead')).status).toBe('escalated')
      expect((await human.completeRequest(id, { approved: true })).status).toBe('completed')
    }
  })

  it('lets only the current assignee answer, when told who answers', async () => {
    const store = create()
    const human = Human({ store })
    const { id } = await store.create(input)
    await human.escalateRequest(id, 'lead')
    for (const respondedBy of ['ann', '', undefined as never]) {
      await expect(human.completeRequest(id, { approved: true }, { respondedBy })).rejects.toThrow(
        /not assigned to/
      )
      await expect(human.rejectRequest(id, 'No', { respondedBy })).rejects.toThrow(
        /not assigned to/
      )
    }
    expect((await store.get(id))?.status).toBe('escalated')
    await human.completeRequest(id, { approved: true }, { respondedBy: 'lead' })
    expect((await store.get(id))?.status).toBe('completed')
  })

  it('accepts any one of several assignees, and nobody when there is none', async () => {
    const store = create()
    const human = Human({ store })
    const { assignee: _assignee, ...unassigned } = input
    const both = await store.create({ ...input, assignee: ['ann', 'bob'] })
    const none = await store.create({ ...unassigned, role: 'finance' })
    expect((await human.rejectRequest(both.id, 'No', { respondedBy: 'bob' })).status).toBe(
      'rejected'
    )
    await expect(
      human.completeRequest(none.id, { approved: true }, { respondedBy: 'ann' })
    ).rejects.toThrow(/not assigned to/)
    // Callers that do not say who answers keep working
    expect((await human.completeRequest(none.id, { approved: true })).status).toBe('completed')
  })
})

describe.each(stores.slice(0, 2))('%s on its own', (_name, create) => {
  it('refuses to escalate a decided request', async () => {
    const store = create()
    const { id } = await store.create(input)
    await store.complete(id, { approved: false })
    await expect(store.escalate(id, 'lead')).rejects.toThrow(/already completed/)
  })

  it('checks and records who answers', async () => {
    const store = create()
    const { id } = await store.create(input)
    await expect(store.complete(id, { approved: true }, { respondedBy: 'eve' })).rejects.toThrow(
      /not assigned to/
    )
    const done = await store.complete(id, { approved: true }, { respondedBy: 'ann' })
    expect(done.respondedBy).toBe('ann')
    const other = await store.create(input)
    const rejected = await store.reject(other.id, 'No', { respondedBy: 'ann' })
    expect(rejected.respondedBy).toBe('ann')
  })

  it('lets a decision win that arrives during an escalation', async () => {
    const store = create()
    const human = Human({ store })
    const { id } = await store.create(input)
    const [escalated, decided] = await Promise.allSettled([
      human.escalateRequest(id, 'lead'),
      store.complete(id, { approved: false }),
    ])
    expect(decided.status).toBe('fulfilled')
    expect(escalated.status).toBe('rejected')
    expect(await store.get(id)).toMatchObject({ status: 'completed', assignee: 'ann' })
  })
})

describe('a store that lets an escalation overwrite a decision', () => {
  /** Decides the request after the manager has read it, and before it escalates */
  class RacingStore extends PlainStore {
    decide: (id: string) => Promise<unknown> = async () => {}
    override async escalate(id: string, to: string): Promise<HumanRequest> {
      await this.decide(id)
      return super.escalate(id, to)
    }
  }

  it.each([
    ['completed', (store: RacingStore, id: string) => store.complete(id, { approved: false })],
    ['rejected', (store: RacingStore, id: string) => store.reject(id, 'No')],
  ] as const)('gets the %s decision back', async (status, decide) => {
    const store = new RacingStore()
    const { id } = await store.create(input)
    store.decide = (id) => decide(store, id)
    await expect(Human({ store }).escalateRequest(id, 'lead')).rejects.toThrow(
      `Request ${id} is already ${status}`
    )
    expect(await store.get(id)).toMatchObject({ status, assignee: 'ann' })
  })

  it('does not take a draft response for a decision', async () => {
    const store = new RacingStore()
    const { id } = await store.create(input)
    store.decide = (id) => store.update(id, { response: { approved: true } })
    expect((await Human({ store }).escalateRequest(id, 'lead')).status).toBe('escalated')
  })
})

describe.each(stores)('waiting for an answer with %s', (_name, create) => {
  const ask = async (options: { autoEscalate?: boolean; timeout?: number } = {}) => {
    const store = create()
    const human = Human({ store, autoEscalate: options.autoEscalate ?? false })
    const answer = human.approve({
      title: 'Pay',
      description: 'Pay invoice 7',
      subject: 'Invoice 7',
      input: {},
      assignee: 'ann',
      escalatesTo: 'lead',
      timeout: options.timeout ?? 1500,
    })
    const settled = answer.then(
      (value) => ({ value }),
      (error: Error) => ({ error: error.message })
    )
    await vi.advanceTimersByTimeAsync(0)
    const [request] = await store.list()
    return { store, human, settled, id: request!.id }
  }

  it('reports an answer given after the last poll', async () => {
    const { human, settled, id, store } = await ask()
    await vi.advanceTimersByTimeAsync(1400)
    await human.completeRequest(id, { approved: true })
    await vi.advanceTimersByTimeAsync(200)
    expect(await settled).toEqual({ value: { approved: true } })
    expect((await store.get(id))?.status).toBe('completed')
  })

  it.each([false, true])(
    'reports a refusal or cancellation as it is, with autoEscalate %s',
    async (autoEscalate) => {
      for (const at of [100, 1400]) {
        const refused = await ask({ autoEscalate })
        await vi.advanceTimersByTimeAsync(at)
        await refused.human.rejectRequest(refused.id, 'Too much')
        await vi.advanceTimersByTimeAsync(3000)
        expect(await refused.settled).toEqual({
          error: `Request ${refused.id} was rejected: Too much`,
        })
        expect(await refused.store.get(refused.id)).toMatchObject({
          status: 'rejected',
          assignee: 'ann',
        })
        const cancelled = await ask({ autoEscalate })
        await vi.advanceTimersByTimeAsync(at)
        await cancelled.human.cancelRequest(cancelled.id)
        await vi.advanceTimersByTimeAsync(3000)
        expect(await cancelled.settled).toEqual({
          error: `Request ${cancelled.id} was cancelled`,
        })
        expect((await cancelled.store.get(cancelled.id))?.status).toBe('cancelled')
      }
    }
  )

  it('times out without an answer, and stays escalatable', async () => {
    const { human, settled, id, store } = await ask()
    await vi.advanceTimersByTimeAsync(1500)
    expect(await settled).toEqual({ error: `Request ${id} timed out after 1500ms` })
    expect((await store.get(id))?.status).toBe('timeout')
    expect((await human.escalateRequest(id, 'lead')).status).toBe('escalated')
  })

  it('escalates at the timeout with autoEscalate', async () => {
    const { settled, id, store } = await ask({ autoEscalate: true })
    await vi.advanceTimersByTimeAsync(1500)
    expect(await settled).toHaveProperty('error')
    expect(await store.get(id)).toMatchObject({ status: 'escalated', assignee: 'lead' })
  })

  it.each([false, true])(
    'keeps an escalation made while waiting open, with autoEscalate %s',
    async (autoEscalate) => {
      const { human, settled, id, store } = await ask({ autoEscalate })
      await vi.advanceTimersByTimeAsync(1400)
      await human.escalateRequest(id, 'director')
      await vi.advanceTimersByTimeAsync(100)
      expect(await settled).toHaveProperty('error')
      expect(await store.get(id)).toMatchObject({ status: 'escalated', assignee: 'director' })
    }
  )

  it('stops polling after the timeout', async () => {
    const { settled } = await ask()
    await vi.advanceTimersByTimeAsync(1500)
    await settled
    expect(vi.getTimerCount()).toBe(0)
  })
})

it('reports an empty answer as an answer', async () => {
  const human = Human()
  const answer = human.ask({ title: 'Note', question: 'Anything to add?', timeout: 1500 })
  answer.catch(() => {})
  await vi.advanceTimersByTimeAsync(0)
  const { items } = await human.getQueue({ name: 'open' })
  await human.completeRequest(items[0]!.id, '')
  await vi.advanceTimersByTimeAsync(2000)
  expect(await answer).toBe('')
})
