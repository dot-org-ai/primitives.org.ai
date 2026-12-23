/** HUMAN_REVIEW_RETENTION_DAYS deletes closed reviews, and nothing else. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { env, runInDurableObject } from 'cloudflare:test'
import { scopeName, type Scope } from 'digital-objects/scope'
import { HumanReviewServiceCore, HumanReviewStateDO } from '../src/worker.js'

const DAY = 86_400_000
const base: Scope = { tenant: 'one', env: 'test', ns: 'retention', branch: 'main', variant: 'x' }
const params = { type: 'approval', title: 'Pay', description: 'Pay it', content: {} } as const
const ann = { decidedBy: 'ann' }

let reviews: HumanReviewServiceCore
beforeEach(() => {
  reviews = new HumanReviewServiceCore(env, { scope: base })
})
const owner = () => env.HUMAN_REVIEW_STATE.get(env.HUMAN_REVIEW_STATE.idFromName(scopeName(base)))

/** A new owner over the same storage, as after a restart, with the setting of a new deployment */
function restarted<T>(
  days: unknown,
  use: (owner: HumanReviewStateDO, storage: DurableObjectStorage) => Promise<T>
): Promise<T> {
  return runInDurableObject(owner(), (_, state) =>
    use(
      new HumanReviewStateDO(state, {
        ...env,
        ...(days !== undefined && { HUMAN_REVIEW_RETENTION_DAYS: days as number }),
      }),
      state.storage
    )
  )
}

/** A start, and then the alarm if there is one. Returns when it goes off next. */
const wake = (days: unknown) =>
  restarted(days, async (state, storage) => {
    await state.getQueue()
    if ((await storage.getAlarm()) === null) return null
    await storage.deleteAlarm()
    await state.alarm()
    return storage.getAlarm()
  })

const left = async (days?: unknown) =>
  (await restarted(days, (state) => state.getQueue())).map(({ title }) => title).sort()

/** One review for each way to be open or closed */
async function make() {
  const ids: Record<string, string> = {}
  for (const title of ['open', 'progress', 'approved', 'rejected', 'cancelled', 'late']) {
    const timeout = title === 'late' ? { timeout: 1 } : {}
    ids[title] = (await reviews.requestReview({ ...params, title, ...timeout })).id
  }
  await reviews.updateStatus(ids['progress']!, 'in_progress')
  await reviews.approve(ids['approved']!, ann)
  await reviews.reject(ids['rejected']!, { ...ann, reason: 'No' })
  await reviews.updateStatus(ids['cancelled']!, 'cancelled')
  await new Promise((resolve) => setTimeout(resolve, 5))
  return ids
}
const all = ['approved', 'cancelled', 'late', 'open', 'progress', 'rejected']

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

const about = (time: number) => (alarm: number | null) =>
  alarm !== null && Math.abs(alarm - time) < 60_000

describe('HUMAN_REVIEW_RETENTION_DAYS', () => {
  it('is off unless it is set', async () => {
    await make()
    await age(5000)
    expect(await wake(undefined)).toBeNull()
    expect(await left()).toEqual(all)
  })

  it('deletes closed reviews when their time is over, and never open ones', async () => {
    await make()
    await age(31)
    const recent = await reviews.requestReview({ ...params, title: 'recent' })
    await restarted(undefined, (state) => state.approve(recent.id, ann))
    expect(await wake(30)).toSatisfy(about(Date.now() + 30 * DAY))
    expect(await left()).toEqual(['open', 'progress', 'recent'])
  })

  it('leaves nothing of a deleted review, and nobody can decide it', async () => {
    const ids = await make()
    await age(31)
    await wake(30)
    await restarted(30, async (state) => {
      for (const id of ['approved', 'rejected', 'cancelled', 'late'].map((name) => ids[name]!)) {
        expect(await state.getRequest(id)).toBeNull()
        expect(await state.getDecision(id)).toBeNull()
        expect(await state.listFeedback(id)).toEqual([])
        const denied = { denied: `Request not found: ${id}` }
        expect(await state.approve(id, { decidedBy: 'bob' })).toEqual(denied)
        expect(await state.reject(id, { decidedBy: 'bob', reason: 'No' })).toEqual(denied)
        expect(await state.updateStatus(id, 'pending')).toEqual(denied)
        expect(await state.assign(id, 'bob')).toEqual(denied)
        const feedback = { requestId: id, feedbackBy: 'bob', comments: 'Late' }
        expect(await state.addFeedback(feedback)).toEqual(denied)
      }
    })
    expect(await left()).toEqual(['open', 'progress'])
  })

  it('keeps them until then, and wakes up for the first that is due', async () => {
    await make()
    await age(20)
    const next = await wake(30)
    expect(next).toSatisfy(about(Date.now() + 10 * DAY))
    expect(await left(30)).toEqual(all)
    // Another start leaves the alarm as it is
    expect(await restarted(30, (_, storage) => storage.getAlarm())).toBe(next)
  })

  it('wakes up for a review that is closed, or times out, later', async () => {
    await restarted(30, async (state, storage) => {
      const open = await state.requestReview(params)
      if ('denied' in open) throw new Error(open.denied)
      expect(await storage.getAlarm()).toBeNull()
      await state.requestReview({ ...params, timeout: 2 * DAY })
      expect(await storage.getAlarm()).toSatisfy(about(Date.now() + 32 * DAY))
      await state.approve(open.id, ann)
      expect(await storage.getAlarm()).toSatisfy(about(Date.now() + 30 * DAY))
    })
  })

  it('applies within a day when it is new or shorter than before', async () => {
    await make()
    await age(20)
    expect(await wake(100)).toSatisfy(about(Date.now() + 80 * DAY))
    const alarm = await restarted(10, async (state, storage) => {
      await state.getQueue()
      return storage.getAlarm()
    })
    expect(alarm).toSatisfy(about(Date.now() + DAY))
    await wake(10)
    expect(await left(10)).toEqual(['open', 'progress'])
  })

  it('goes on after an older version ran, which has no alarm', async () => {
    const ids = await make()
    await age(20)
    await wake(30)
    // The older version loses the alarm, still knows every decision, and records another one
    await restarted(undefined, async (state, storage) => {
      await storage.deleteAlarm()
      expect(await state.getDecision(ids['approved']!)).toMatchObject(ann)
      expect(await state.approve(ids['approved']!, { decidedBy: 'bob' })).toHaveProperty('denied')
      expect(await state.approve(ids['open']!, ann)).toMatchObject({ decision: 'approved' })
    })
    await age(11)
    await wake(30)
    expect(await left(30)).toEqual(['open', 'progress'])
    await age(20)
    await wake(30)
    expect(await left(30)).toEqual(['progress'])
  })

  it('deletes many at once, and goes on after a failure', async () => {
    const { approved } = await make()
    await runInDurableObject(owner(), async (_, { storage }) => {
      const record = await storage.get<{ request: object }>(`review:${approved}`)
      for (let n = 0; n < 200; n++) {
        const request = { ...record!.request, id: `req_${n}` }
        await storage.put(`review:req_${n}`, { ...record, request })
      }
    })
    await age(31)
    await restarted(30, async (state, storage) => {
      const remove = storage.delete.bind(storage) as (keys: string[]) => Promise<number>
      let calls = 0
      const spy = vi
        .spyOn(storage, 'delete')
        .mockImplementation(((keys: string[]) =>
          ++calls === 2 ? Promise.reject(new Error('stopped')) : remove(keys)) as never)
      await expect(state.alarm()).rejects.toThrow('stopped')
      const kept = (await storage.list({ prefix: 'review:' })).size
      expect(kept).toBe(206 - 128)
      expect(await state.getQueue()).toHaveLength(kept)
      // The runtime tries a failed alarm again
      await state.alarm()
      spy.mockRestore()
    })
    expect(await left()).toEqual(['open', 'progress'])
  })

  it.each([
    ['a retention of 99999 days', 99999, 2 * DAY],
    ['a retention that no date can hold', 1e302, 2 * DAY],
    ['a timeout far away', 30, 1e15],
    ['a timeout that no date can hold', 30, 1e300],
  ])('takes %s, for which no alarm can be set', async (_, days, timeout) => {
    const ids = await make()
    await age(400)
    await restarted(days, async (state, storage) => {
      const late = await state.requestReview({ ...params, title: 'far', timeout })
      if ('denied' in late) throw new Error(late.denied)
      expect(await state.approve(ids['open']!, ann)).toMatchObject({ decision: 'approved' })
      expect(await state.getDecision(ids['open']!)).toMatchObject(ann)
      await storage.deleteAlarm()
      await state.alarm()
      expect(await storage.getAlarm()).toSatisfy(
        about(Date.now() + (days === 30 ? 30 * DAY : 365 * DAY))
      )
    })
    const closed = days === 30 ? [] : ['approved', 'cancelled', 'late', 'rejected']
    expect(await left(days)).toEqual([...closed, 'far', 'open', 'progress'].sort())
  })

  it('sleeps for a year at most when only a review far away can close', async () => {
    await restarted(30, async (state, storage) => {
      await state.requestReview({ ...params, title: 'far', timeout: 1e15 })
      expect(await storage.getAlarm()).toSatisfy(about(Date.now() + 365 * DAY))
      await storage.deleteAlarm()
      await state.alarm()
      expect(await storage.getAlarm()).toSatisfy(about(Date.now() + 365 * DAY))
      expect(await state.getQueue()).toHaveLength(1)
    })
  })

  it('sets an alarm again soon if its time passed and it did not go off', async () => {
    await make()
    await age(20)
    await restarted(30, async (state, storage) => {
      const passed = vi.spyOn(storage, 'getAlarm').mockResolvedValue(Date.now() - 5 * DAY)
      await state.getQueue()
      passed.mockRestore()
      const alarm = await storage.getAlarm()
      expect(alarm).toBeGreaterThan(Date.now())
      expect(alarm).toBeLessThan(Date.now() + 60_000)
    })
  })

  it('leaves an alarm alone that is due just now, or it would not run', async () => {
    await make()
    await age(31)
    await restarted(30, async (state, storage) => {
      const due = vi.spyOn(storage, 'getAlarm').mockResolvedValue(Date.now() - 1000)
      const set = vi.spyOn(storage, 'setAlarm')
      await state.getQueue()
      expect(due).toHaveBeenCalled()
      expect(set).not.toHaveBeenCalled()
      due.mockRestore()
      set.mockRestore()
    })
  })

  it('takes a text, as a variable can be, and refuses what is not a number of days', async () => {
    await make()
    await age(31)
    await wake('30')
    expect(await left()).toEqual(['open', 'progress'])
    for (const wrong of ['', ' ', 'a month', 0, -1, NaN, Infinity, true, null, [30], {}]) {
      await expect(left(wrong)).rejects.toThrow('HUMAN_REVIEW_RETENTION_DAYS must be')
    }
  })
})
