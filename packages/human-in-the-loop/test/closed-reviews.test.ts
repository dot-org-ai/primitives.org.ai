/** Closed reviews in storage: read when asked for, and deleted only with a retention. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { env, runInDurableObject } from 'cloudflare:test'
import { scopeName, type Scope } from 'digital-objects/scope'
import { HumanReviewServiceCore, HumanReviewStateDO } from '../src/worker.js'

const DAY = 86_400_000
const base: Scope = { tenant: 'one', env: 'test', ns: 'closed', branch: 'main', variant: 'x' }
const params = { type: 'approval', title: 'Pay', description: 'Pay it', content: {} } as const

let reviews: HumanReviewServiceCore
beforeEach(() => {
  reviews = new HumanReviewServiceCore(env, { scope: base })
})
const owner = () => env.HUMAN_REVIEW_STATE.get(env.HUMAN_REVIEW_STATE.idFromName(scopeName(base)))

/** A new owner over the same storage, as after a restart, with the settings of a new deployment */
function restarted<T>(
  use: (
    owner: HumanReviewStateDO,
    storage: DurableObjectStorage,
    ctx: DurableObjectState
  ) => Promise<T>,
  days?: unknown
): Promise<T> {
  return runInDurableObject(owner(), (_, state) =>
    use(
      new HumanReviewStateDO(state, {
        ...env,
        ...(days !== undefined && { HUMAN_REVIEW_RETENTION_DAYS: days as number }),
      }),
      state.storage,
      state
    )
  )
}

const keys = () =>
  runInDurableObject(owner(), async (_, { storage }) => [...(await storage.list()).keys()].sort())

/** One review for each way to be open or closed */
async function make() {
  const ids: Record<string, string> = {}
  for (const name of ['open', 'progress', 'approved', 'rejected', 'cancelled', 'late']) {
    const timeout = name === 'late' ? 1 : undefined
    ids[name] = (
      await reviews.requestReview({
        ...params,
        title: name,
        ...(timeout !== undefined && { timeout }),
      })
    ).id
  }
  await reviews.updateStatus(ids['progress']!, 'in_progress')
  await reviews.approve(ids['approved']!, { decidedBy: 'ann' })
  await reviews.reject(ids['rejected']!, { decidedBy: 'ann', reason: 'No' })
  await reviews.updateStatus(ids['cancelled']!, 'cancelled')
  await new Promise((resolve) => setTimeout(resolve, 5))
  return ids as Record<'open' | 'progress' | 'approved' | 'rejected' | 'cancelled' | 'late', string>
}

/** Move all dates in what is stored to the past */
const age = (days: number) =>
  runInDurableObject(owner(), async (_, { storage }) => {
    const older = (value: unknown): unknown =>
      value instanceof Date
        ? new Date(value.getTime() - days * DAY)
        : Array.isArray(value)
        ? value.map(older)
        : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).map(([key, each]) => [key, older(each)]))
        : value
    for (const [key, value] of await storage.list()) await storage.put(key, older(value))
  })

const everything = async (state: HumanReviewStateDO, ids: Record<string, string>) => ({
  queue: await state.getQueue(),
  page: await state.getQueue({ sortBy: 'updatedAt', sortDirection: 'asc', offset: 1, limit: 3 }),
  closed: await state.getQueue({ filters: { status: ['completed', 'timeout'] } }),
  open: await state.getQueue({ filters: { status: ['pending', 'in_progress'] } }),
  stats: await state.getQueueStats(),
  each: await Promise.all(
    Object.values(ids).map(async (id) => [
      await state.getRequest(id),
      await state.getDecision(id),
      await state.listFeedback(id),
    ])
  ),
})

describe('closed reviews', () => {
  it('answer as before after a restart', async () => {
    const ids = await make()
    await reviews.addFeedback({ requestId: ids.approved, feedbackBy: 'bob', comments: 'Late' })
    const before = await runInDurableObject(owner(), (state) =>
      everything(state as HumanReviewStateDO, ids)
    )
    expect(before.queue).toHaveLength(6)
    expect(before.closed.map(({ title }) => title).sort()).toEqual(['approved', 'late'])
    expect(before.open.map(({ title }) => title).sort()).toEqual(['open', 'progress'])
    expect(before.stats).toMatchObject({ total: 6, completed: 1, rejected: 1, pending: 1 })
    expect(await restarted((state) => everything(state, ids))).toEqual(before)
    // Twice, because the first start stores the one that is late as closed
    expect(await restarted((state) => everything(state, ids))).toEqual(before)
  })

  it('are not read at the start, or for a queue of open ones', async () => {
    const ids = await make()
    await restarted((state) => state.getRequest(ids.open))
    await restarted(async (_, storage, ctx) => {
      const list = vi.spyOn(storage, 'list')
      const get = vi.spyOn(storage, 'get')
      const state = new HumanReviewStateDO(ctx, env)
      await state.getQueue({ filters: { status: ['pending', 'in_progress', 'escalated'] } })
      const read: string[] = []
      for (const { value } of list.mock.results) read.push(...(await value).keys())
      expect(read.sort()).toEqual([`review:${ids.open}`, `review:${ids.progress}`].sort())
      get.mockClear()
      expect(await state.getRequest(ids.approved)).toMatchObject({ status: 'completed' })
      expect(get.mock.calls).toEqual([[`closed:${ids.approved}`]])
      vi.restoreAllMocks()
    })
  })

  it('stay closed, and take feedback', async () => {
    const ids = await make()
    await restarted(async (state) => {
      for (const id of [ids.approved, ids.rejected, ids.cancelled, ids.late]) {
        expect(await state.approve(id, { decidedBy: 'bob' })).toHaveProperty('denied')
        expect(await state.assign(id, 'bob')).toHaveProperty('denied')
      }
    })
    const comments = ['a', 'b', 'c', 'd', 'e']
    const add = (text: string) =>
      reviews.addFeedback({ requestId: ids.rejected, feedbackBy: 'bob', comments: text })
    await Promise.all(comments.map(add))
    expect(await reviews.listFeedback(ids.rejected)).toHaveLength(5)
  })

  it('of an older version are found, also when the first start stops halfway', async () => {
    const ids = await make()
    const count = 70
    await runInDurableObject(owner(), async (_, { storage }) => {
      // Older versions stored all under review:
      for (const [key, value] of await storage.list({ prefix: 'closed:' })) {
        await storage.put(key.replace('closed:', 'review:'), value)
        await storage.delete(key)
      }
      const record = await storage.get<{ request: object }>(`review:${ids.approved}`)
      for (let n = 0; n < count; n++) {
        const request = { ...record!.request, id: `req_${n}` }
        await storage.put(`review:req_${n}`, { ...record, request })
      }
    })
    await restarted(async (_, storage, ctx) => {
      const transaction = storage.transaction.bind(storage)
      let left = 1
      vi.spyOn(storage, 'transaction').mockImplementation((run) =>
        left-- > 0 ? transaction(run) : Promise.reject(new Error('stopped'))
      )
      const state = new HumanReviewStateDO(ctx, env)
      await expect(state.getQueueStats()).rejects.toThrow('stopped')
      vi.restoreAllMocks()
      expect(await state.getQueueStats()).toMatchObject({ total: 6 + count, completed: 1 + count })
    })
    expect((await keys()).filter((key) => key.startsWith('review:'))).toHaveLength(2)
  })
})

describe('HUMAN_REVIEW_RETENTION_DAYS', () => {
  /** A start and, if that asks for it, an alarm at once. The runtime must not send that one too. */
  const run = (days?: unknown) =>
    restarted(async (state, storage) => {
      const set = vi.spyOn(storage, 'setAlarm').mockImplementation(async () => {})
      await state.getQueue()
      const started = set.mock.calls.length > 0
      if (started) await state.alarm()
      const next = set.mock.calls.slice(1).at(-1)?.[0] as number | undefined
      set.mockRestore()
      if (next !== undefined) await storage.setAlarm(next)
      return { started, next }
    }, days)

  it('is off unless it is set', async () => {
    await make()
    await age(5000)
    expect(await run()).toEqual({ started: false, next: undefined })
    expect(await restarted((state) => state.getQueue())).toHaveLength(6)
  })

  it('deletes closed reviews when their time is over, and never open ones', async () => {
    const ids = await make()
    await age(31)
    const recent = (await reviews.requestReview(params)).id
    await restarted((state) => state.approve(recent, { decidedBy: 'ann' }))
    await run(30)
    await restarted(async (state) => {
      for (const id of [ids.approved, ids.rejected, ids.cancelled, ids.late]) {
        expect(await state.getRequest(id)).toBeNull()
        expect(await state.getDecision(id)).toBeNull()
      }
      expect((await state.getQueue()).map(({ id }) => id).sort()).toEqual(
        [ids.open, ids.progress, recent].sort()
      )
    })
  })

  it('keeps them until then, and wakes up for the first that is due', async () => {
    await make()
    await age(20)
    const { next } = await run(30)
    expect(await restarted((state) => state.getQueue(), 30)).toHaveLength(6)
    expect(Math.abs(next! - (Date.now() + 10 * DAY))).toBeLessThan(60_000)
    // Another start leaves the alarm as it is
    expect(await run(30)).toEqual({ started: false, next: undefined })
    expect(await restarted((_, storage) => storage.getAlarm(), 30)).toBe(next)
  })

  it('wakes up for a review that is closed, or times out, later', async () => {
    await restarted(async (state, storage) => {
      const open = await state.requestReview(params)
      if ('denied' in open) throw new Error(open.denied)
      await storage.deleteAlarm()
      const timed = await state.requestReview({ ...params, timeout: 2 * DAY })
      expect(timed).toHaveProperty('id')
      expect(Math.abs((await storage.getAlarm())! - (Date.now() + 32 * DAY))).toBeLessThan(60_000)
      await state.approve(open.id, { decidedBy: 'ann' })
      expect(Math.abs((await storage.getAlarm())! - (Date.now() + 30 * DAY))).toBeLessThan(60_000)
    }, 30)
  })

  it('applies when it is shorter than before, or on again', async () => {
    await make()
    await age(20)
    await run(30)
    expect(await restarted((state) => state.getQueue(), 30)).toHaveLength(6)
    await run(10)
    expect(await restarted((state) => state.getQueue())).toHaveLength(2)
    await make()
    await age(20)
    await run()
    await run(10)
    expect(await restarted((state) => state.getQueue())).toHaveLength(4)
  })

  it('takes a text, as a variable can be, and refuses what is not a number of days', async () => {
    await make()
    await age(31)
    await run('30')
    expect(await restarted((state) => state.getQueue())).toHaveLength(2)
    for (const wrong of ['', 'a month', 0, -1, NaN, Infinity]) {
      await expect(restarted((state) => state.getQueue(), wrong)).rejects.toThrow(
        'HUMAN_REVIEW_RETENTION_DAYS must be'
      )
    }
  })
})
