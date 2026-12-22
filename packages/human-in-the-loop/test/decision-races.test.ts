/** A decision that a store has accepted must survive whatever happens at the same moment. */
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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** A store over a network, whose every operation is one transaction */
class RemoteStore extends InMemoryHumanStore {
  private async remote<T>(run: () => Promise<T>, delay = 7): Promise<T> {
    await sleep(delay)
    const result = await run()
    await sleep(8)
    return result
  }
  override get<T extends HumanRequest>(id: string) {
    return this.remote(() => super.get<T>(id))
  }
  override update<T extends HumanRequest>(id: string, updates: Partial<T>) {
    return this.remote(() => super.update<T>(id, updates))
  }
  override complete<T extends HumanRequest>(id: string, response: T['response']): Promise<T> {
    return this.remote(async () => {
      const request = (await super.get<T>(id))!
      if (!['pending', 'escalated'].includes(request.status)) throw new Error('closed')
      const { timeout, escalatedAt, createdAt } = request
      const isLate = Date.now() >= (escalatedAt ?? createdAt).getTime() + timeout!
      if (isLate) throw new Error('timed out')
      return super.update<T>(id, {
        status: 'completed',
        response,
        completedAt: new Date(),
      } as Partial<T>)
    }, 20) // so that some answers reach the store when their time has passed
  }
  override escalate(id: string, assignee: string): Promise<HumanRequest> {
    return this.remote(() => super.update(id, { status: 'escalated', assignee }))
  }
}

const stores: Array<[string, () => HumanStore]> = [
  ['InMemoryHumanStore', () => new InMemoryHumanStore()],
  ['the enhanced store', () => new EnhancedInMemoryStore({ checkExpirationInterval: 0 })],
  ['a remote store', () => new RemoteStore()],
]

describe.each(stores)('an answer near the deadline with %s', (_name, create) => {
  it.each([false, true])('reaches the caller, with autoEscalate %s', async (autoEscalate) => {
    let accepted = 0
    for (let offset = -80; offset <= 20; offset++) {
      const store = create()
      const human = Human({ store, autoEscalate })
      const caller = human
        .approve({
          title: 'Pay',
          description: 'Pay invoice 7',
          subject: 'Invoice 7',
          input: {},
          assignee: 'ann',
          escalatesTo: 'lead',
          timeout: 1500,
        })
        .then(
          (value) => ({ value }),
          (error: Error) => ({ error: error.message })
        )
      const [request] = await store.list()
      const { id } = request!
      const answer = sleep(1500 + offset)
        .then(() => human.completeRequest(id, { approved: true }))
        .then(
          () => true,
          () => false
        )
      await vi.advanceTimersByTimeAsync(4000)
      const result = await caller
      const pending = store.get(id)
      await vi.advanceTimersByTimeAsync(20)
      const final = await pending
      if (await answer) {
        accepted++
        expect(final?.status, `offset ${offset}`).toBe('completed')
        // Once escalated, the new assignee may answer after the caller has given up
        if (!final?.escalatedAt) expect(result).toEqual({ value: { approved: true } })
      } else {
        expect(result).toEqual({ error: `Request ${id} timed out after 1500ms` })
        expect(final?.status).toBe(autoEscalate ? 'escalated' : 'timeout')
      }
    }
    expect(accepted).toBeGreaterThan(10)
  })
})

describe.each(stores.slice(0, 2))('%s in one tick', (_name, create) => {
  it('accepts one of several decisions', async () => {
    const store = create()
    const { id } = await store.create(input)
    const results = await Promise.allSettled([
      store.complete(id, { approved: true }),
      store.reject(id, 'No'),
      store.complete(id, { approved: true }),
    ])
    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'rejected', 'rejected'])
    expect(await store.get(id)).not.toHaveProperty('rejectionReason')
  })

  it('does not reopen a request that is decided first', async () => {
    const store = create()
    const { id } = await store.create(input)
    const [, escalated] = await Promise.allSettled([
      store.complete(id, undefined),
      store.escalate(id, 'lead'),
    ])
    expect(escalated!.status).toBe('rejected')
    expect((await store.get(id))?.status).toBe('completed')
  })

  it('does not accept an answer from the previous assignee', async () => {
    const store = create()
    const { id } = await store.create(input)
    const [, answered] = await Promise.allSettled([
      store.escalate(id, 'lead'),
      store.complete(id, { approved: true }, { respondedBy: 'ann' }),
    ])
    expect(answered!.status).toBe('rejected')
    expect(await store.get(id)).toMatchObject({ status: 'escalated', assignee: 'lead' })
  })
})

describe('a store that checks nothing', () => {
  /** Runs `meanwhile` after the manager has read a request, and before it writes */
  class RacingStore extends InMemoryHumanStore {
    meanwhile: ((id: string) => Promise<unknown>) | undefined
    private async race(id: string) {
      const { meanwhile } = this
      this.meanwhile = undefined
      await meanwhile?.(id)
    }
    override async escalate(id: string, assignee: string): Promise<HumanRequest> {
      await this.race(id)
      return super.update(id, { status: 'escalated', assignee })
    }
    override async update<T extends HumanRequest>(id: string, updates: Partial<T>): Promise<T> {
      if (updates.status === 'timeout') await this.race(id)
      return super.update(id, updates)
    }
  }
  const close = (store: RacingStore, fields: Partial<HumanRequest>) => (id: string) =>
    store.update(id, { completedAt: new Date(), ...fields })

  it.each([
    ['completed', { status: 'completed', response: undefined }],
    ['cancelled', { status: 'cancelled' }],
  ] as const)('keeps a %s request closed without a response', async (status, fields) => {
    const store = new RacingStore()
    const { id } = await store.create({ ...input, timeout: 1000 })
    store.meanwhile = close(store, fields)
    await expect(Human({ store }).escalateRequest(id, 'lead')).rejects.toThrow(
      `Request ${id} is already ${status}`
    )
    expect(await store.get(id)).toMatchObject({ status, assignee: 'ann' })
  })

  it('does not turn a draft into an approval when the request is cancelled', async () => {
    const store = new RacingStore()
    const { id } = await store.create({ ...input, response: { approved: true } })
    store.meanwhile = close(store, { status: 'cancelled' })
    await expect(Human({ store }).escalateRequest(id, 'lead')).rejects.toThrow(/cancelled/)
    expect((await store.get(id))?.status).toBe('cancelled')
  })

  it('does not take a draft for a decision when the store times the request out', async () => {
    const store = new RacingStore()
    const { id } = await store.create({ ...input, timeout: 1000 })
    await vi.advanceTimersByTimeAsync(1000)
    // Both writes come between the read and the write of the manager
    store.meanwhile = async (id) => {
      await store.update(id, { response: { approved: true } })
      await close(store, { status: 'escalated' })(id)
    }
    expect((await Human({ store }).escalateRequest(id, 'lead')).status).toBe('escalated')

    const caller = Human({ store })
      .approve({ ...input, subject: 'S', timeout: 1500 })
      .catch((error: Error) => error.message)
    store.meanwhile = async (id) => {
      await store.update(id, { response: { approved: true } })
      await store.update(id, { completedAt: new Date() })
    }
    await vi.advanceTimersByTimeAsync(2000)
    expect(await caller).toMatch(/timed out/)
    expect((await store.list({ status: ['timeout'] })).length).toBe(1)
  })

  it('escalates a request that the store expired meanwhile', async () => {
    const store = new RacingStore()
    const { id } = await store.create({ ...input, timeout: 1000 })
    await vi.advanceTimersByTimeAsync(1000)
    store.meanwhile = (id) => store.update(id, { status: 'escalated', completedAt: new Date() })
    expect((await Human({ store }).escalateRequest(id, 'lead')).status).toBe('escalated')
  })

  it('refuses to escalate a timed out request that holds a decision', async () => {
    const store = new InMemoryHumanStore()
    const timedOut = { ...input, status: 'timeout', timeout: 1000 } as const
    const approved = await store.create({
      ...timedOut,
      response: { approved: true },
      completedAt: new Date(),
    })
    const refused = await store.create({ ...timedOut, rejectionReason: 'No' })
    for (const { id } of [approved, refused]) {
      await expect(Human({ store }).escalateRequest(id, 'lead')).rejects.toThrow(/already/)
      await expect(store.escalate(id, 'lead')).rejects.toThrow(/already/)
    }
    // A draft is not a decision, also when the store records when the request timed out
    const draft = await store.create({
      ...timedOut,
      response: { approved: true },
      completedAt: new Date(Date.now() + 1000),
    })
    expect((await Human({ store }).escalateRequest(draft.id, 'lead')).status).toBe('escalated')
  })

  it.each([
    ['an answer', { status: 'completed', response: 'done' }, { value: 'done' }],
    ['no output', { status: 'completed', response: undefined }, { value: undefined }],
    ['a refusal', { status: 'rejected', rejectionReason: 'No' }, { error: /was rejected: No/ }],
    ['an escalation', { status: 'escalated', assignee: 'boss' }, { error: /timed out/ }],
  ] as const)('keeps %s that arrives while it times out', async (_name, fields, outcome) => {
    const store = new RacingStore()
    const caller = Human({ store })
      .do({ title: 'T', instructions: 'T', input: {}, assignee: 'ann', timeout: 1500 })
      .then(
        (value) => ({ value }),
        (error: Error) => ({ error: error.message })
      )
    store.meanwhile = (id) =>
      store.update(id, {
        ...fields,
        ...(fields.status === 'escalated'
          ? { escalatedAt: new Date() }
          : { completedAt: new Date(Date.now() - 1) }),
      })
    await vi.advanceTimersByTimeAsync(2000)
    const result = await caller
    if ('error' in outcome)
      expect(result).toMatchObject({ error: expect.stringMatching(outcome.error) })
    else expect(result).toEqual(outcome)
    expect((await store.list())[0]).toMatchObject(fields)
  })
})

describe('a store that stops answering', () => {
  it.each([0, 1, 2])('does not keep the caller waiting after %d reads', async (reads) => {
    class Hanging extends InMemoryHumanStore {
      left = reads
      override get<T extends HumanRequest>(id: string): Promise<T | null> {
        return this.left-- > 0 ? super.get<T>(id) : new Promise(() => {})
      }
    }
    const settled = vi.fn()
    Human({ store: new Hanging(), autoEscalate: true })
      .ask({ title: 'T', question: 'T?', timeout: 1500 })
      .catch((error: Error) => settled(error.message))
    await vi.advanceTimersByTimeAsync(1499)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1001)
    expect(settled).toHaveBeenCalledWith(expect.stringMatching(/timed out after 1500ms/))
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([
    ['update', false],
    ['escalate', true],
    ['the update after escalate', true],
  ])('does not keep the caller waiting when %s hangs', async (method, autoEscalate) => {
    const never = () => new Promise<never>(() => {})
    class Hanging extends InMemoryHumanStore {
      override update<T extends HumanRequest>(id: string, updates: Partial<T>): Promise<T> {
        // The store writes an escalation with update() too
        const hangs = method !== 'escalate' && !('assignee' in updates)
        return hangs ? never() : super.update<T>(id, updates)
      }
      override escalate(id: string, to: string): Promise<HumanRequest> {
        return method === 'escalate' ? never() : super.escalate(id, to)
      }
    }
    const settled = vi.fn()
    Human({ store: new Hanging(), autoEscalate })
      .approve({ ...input, subject: 'T', escalatesTo: 'lead', timeout: 1500 })
      .catch((error: Error) => settled(error.message))
    await vi.advanceTimersByTimeAsync(1499)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1001)
    expect(settled).toHaveBeenCalledWith(expect.stringMatching(/timed out after 1500ms/))
    expect(vi.getTimerCount()).toBe(0)
  })

  it('returns an answer that is there when a write hangs', async () => {
    class Hanging extends InMemoryHumanStore {
      override async update<T extends HumanRequest>(id: string, updates: Partial<T>): Promise<T> {
        if (updates.status !== 'timeout') return super.update<T>(id, updates)
        await super.update(id, { status: 'completed', response: 'yes', completedAt: new Date() })
        return new Promise<never>(() => {})
      }
    }
    const caller = Human({ store: new Hanging() }).ask({
      title: 'T',
      question: 'T?',
      timeout: 1500,
    })
    await vi.advanceTimersByTimeAsync(2500)
    expect(await caller).toBe('yes')
  })

  it('waits for a timeout that is longer than one timer can run', async () => {
    const settled = vi.fn()
    Human()
      .ask({ title: 'T', question: 'T?', timeout: 2 ** 31 })
      .then(settled, settled)
    await vi.advanceTimersByTimeAsync(5000)
    expect(settled).not.toHaveBeenCalled()
  })
})
