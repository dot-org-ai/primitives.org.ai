/** Partition checks against real review Durable Objects in the Workers runtime. */
import { describe, expect, it, vi } from 'vitest'
import { createExecutionContext, env, runInDurableObject } from 'cloudflare:test'
import { scopeName, type Scope } from 'digital-objects/scope'
import {
  HumanReviewServiceCore,
  HumanReviewStateDO,
  HumanReviewWorker,
  type Env,
} from '../src/worker.js'

const base: Scope = { tenant: 'one', env: 'test', ns: 'shop', branch: 'main', variant: 'one/two' }
const second: Scope = { ...base, tenant: 'two' }
const others: [string, Scope][] = [
  ['tenant', second],
  ['env', { ...base, env: 'live' }],
  ['ns', { ...base, ns: 'other' }],
  ['branch', { ...base, branch: 'preview' }],
  ['variant', { ...base, variant: 'control' }],
  ['separator', { ...base, branch: 'main/one', variant: 'two' }],
]
const params = {
  type: 'approval',
  title: 'Publish release',
  description: 'Approve the release',
  content: { version: '1' },
} as const

const open = (scope: Scope) => new HumanReviewServiceCore(env, { scope })
const owner = (scope: Scope) =>
  env.HUMAN_REVIEW_STATE.get(env.HUMAN_REVIEW_STATE.idFromName(scopeName(scope)))

// Construct a second owner over the same storage, as eviction and restart do.
function restarted<T>(scope: Scope, use: (owner: HumanReviewStateDO) => Promise<T>): Promise<T> {
  return runInDurableObject(owner(scope), (_, state) => use(new HumanReviewStateDO(state, env)))
}

// Copy a record between owners, so that both scopes hold the same local ID.
async function twins(scope: Scope) {
  const { id } = await open(base).requestReview({ ...params, assignee: 'reviewer' })
  const record = await runInDurableObject(owner(base), (_, state) =>
    state.storage.get(`review:${id}`)
  )
  await runInDurableObject(owner(scope), (_, state) => state.storage.put(`review:${id}`, record))
  return id
}

describe.each(others)('two scopes that differ in %s', (_, scope) => {
  it('keep identical review IDs apart through a decision and a restart', async () => {
    const id = await twins(scope)
    const untouched = await restarted(scope, (state) => state.getRequest(id))
    expect(untouched).toMatchObject({ id, status: 'pending' })

    const mine = open(base)
    await mine.updateStatus(id, 'in_progress', 'reviewer')
    await mine.addFeedback({ requestId: id, feedbackBy: 'reviewer', comments: 'Ours' })
    await mine.escalate(id, { to: 'lead' })
    await mine.assign(id, 'reviewer')
    await mine.approve(id, { decidedBy: 'reviewer' })

    const theirs = await restarted(scope, async (state) => ({
      request: await state.getRequest(id),
      decision: await state.getDecision(id),
      feedback: await state.listFeedback(id),
      stats: await state.getQueueStats(),
    }))
    expect(theirs).toMatchObject({ request: untouched, decision: null, feedback: [] })
    expect(theirs.stats).toMatchObject({ total: 1, pending: 1, completed: 0 })

    const restored = await restarted(base, async (state) => ({
      request: await state.getRequest(id),
      decision: await state.getDecision(id),
      feedback: await state.listFeedback(id),
    }))
    expect(restored).toMatchObject({
      request: { status: 'completed', respondedBy: 'reviewer', createdAt: expect.any(Date) },
      decision: { decision: 'approved', decidedAt: expect.any(Date) },
      feedback: [{ comments: 'Ours' }],
    })
  })
})

describe('cross-tenant references', () => {
  it('cannot read or change a review that exists only in another scope', async () => {
    const { id } = await open(second).requestReview(params)
    const mine = open(base)
    expect(await mine.getRequest(id)).toBeNull()
    expect(await mine.getDecision(id)).toBeNull()
    expect(await mine.listFeedback(id)).toEqual([])
    expect(await mine.getQueue()).toEqual([])
    for (const attempt of [
      () => mine.approve(id, { decidedBy: 'x' }),
      () => mine.reject(id, { decidedBy: 'x', reason: 'x' }),
      () => mine.escalate(id, { to: 'x' }),
      () => mine.assign(id, 'x'),
      () => mine.updateStatus(id, 'completed'),
      () => mine.addFeedback({ requestId: id, feedbackBy: 'x', comments: 'x' }),
    ]) {
      await expect(attempt()).rejects.toThrow(`Request not found: ${id}`)
    }
    expect(await open(second).getRequest(id)).toMatchObject({ status: 'pending' })
  })
})

describe('decisions', () => {
  it('records one decision when reviewers compete', async () => {
    const { id } = await open(base).requestReview(params)
    const results = await Promise.allSettled([
      open(base).approve(id, { decidedBy: 'a' }),
      open(base).reject(id, { decidedBy: 'b', reason: 'No' }),
      open(base).approve(id, { decidedBy: 'c' }),
    ])
    const won = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
    expect(won).toHaveLength(1)
    expect(await open(base).getDecision(id)).toEqual(won[0])
  })

  it('rejects a late decision after the review moves to another reviewer', async () => {
    const service = open(base)
    const { id } = await service.requestReview({ ...params, assignee: ['first', 'backup'] })
    await service.assign(id, 'second')
    await expect(service.approve(id, { decidedBy: 'first' })).rejects.toThrow('assigned')
    await expect(service.updateStatus(id, 'completed', 'first')).rejects.toThrow('assigned')
    await service.escalate(id, { to: 'lead' })
    await expect(service.reject(id, { decidedBy: 'second', reason: 'Late' })).rejects.toThrow(
      'assigned'
    )
    const denied = await restarted(base, (state) => state.approve(id, { decidedBy: 'second' }))
    expect(denied).toMatchObject({ denied: expect.stringContaining('assigned') })
    expect(await service.getDecision(id)).toBeNull()
    expect(await service.approve(id, { decidedBy: 'lead' })).toMatchObject({ decidedBy: 'lead' })
  })

  it('cannot reopen a decided review through a late change', async () => {
    const service = open(base)
    const { id } = await service.requestReview(params)
    await service.reject(id, { decidedBy: 'a', reason: 'No' })
    await expect(service.updateStatus(id, 'pending')).rejects.toThrow('already')
    await expect(service.escalate(id, { to: 'lead' })).rejects.toThrow('already')
    await expect(service.assign(id, 'b')).rejects.toThrow('already')
    expect(await service.getRequest(id)).toMatchObject({ status: 'rejected' })
  })
})

describe('who can decide, and until when', () => {
  type Service = HumanReviewServiceCore
  const decisions: [string, (service: Service, id: string) => Promise<unknown>][] = [
    ['approve', (service, id) => service.approve(id, { decidedBy: 'reviewer' })],
    ['reject', (service, id) => service.reject(id, { decidedBy: 'reviewer', reason: 'No' })],
  ]

  it.each(['completed', 'rejected', 'approved', '', undefined])(
    'does not let updateStatus() set %j, which records no decision',
    async (status) => {
      const service = open(base)
      const { id } = await service.requestReview({ ...params, assignee: 'reviewer' })
      for (const respondedBy of [undefined, 'reviewer']) {
        await expect(service.updateStatus(id, status as never, respondedBy)).rejects.toThrow(
          /Invalid status/
        )
      }
      expect(await service.getRequest(id)).toMatchObject({ status: 'pending' })
      expect(await service.getDecision(id)).toBeNull()
    }
  )

  it.each([[[]], [''], [' '], [['reviewer', '']], [null], [undefined], [7]])(
    'refuses %j as a reviewer',
    async (nobody) => {
      const service = open(base)
      const { id } = await service.requestReview({ ...params, assignee: 'reviewer' })
      const message = /at least one reviewer/
      await expect(service.assign(id, nobody as never)).rejects.toThrow(message)
      await expect(service.escalate(id, { to: nobody as never })).rejects.toThrow(message)
      if (nobody !== undefined) {
        const request = { ...params, assignee: nobody as never }
        await expect(service.requestReview(request)).rejects.toThrow(message)
      }
      await expect(service.approve(id, { decidedBy: 'stranger' })).rejects.toThrow('assigned')
    }
  )

  it('lets nobody decide a stored review whose list of reviewers is empty', async () => {
    const service = open(base)
    const { id } = await service.requestReview(params)
    await runInDurableObject(owner(base), async (_, state) => {
      const record = await state.storage.get<object>(`review:${id}`)
      await state.storage.put(`review:${id}`, { ...record, holder: [] })
    })
    const result = await restarted(base, (state) => state.approve(id, { decidedBy: 'x' }))
    expect(result).toMatchObject({ denied: expect.stringContaining('assigned') })
  })

  it.each([undefined, '', ' '])('refuses a decision by %j', async (decidedBy) => {
    const service = open(base)
    const { id } = await service.requestReview(params)
    const message = 'decidedBy is required'
    const by = { decidedBy: decidedBy as string }
    await expect(service.approve(id, by)).rejects.toThrow(message)
    await expect(service.reject(id, { ...by, reason: 'No' })).rejects.toThrow(message)
  })

  describe.each(decisions)('%s', (_name, decide) => {
    it.each(['cancelled', 'timeout'] as const)('refuses a %s review', async (status) => {
      const service = open(base)
      const { id } = await service.requestReview({ ...params, assignee: 'reviewer' })
      await service.updateStatus(id, status)
      await expect(decide(service, id)).rejects.toThrow(`Request already ${status}`)
      await expect(service.updateStatus(id, 'pending')).rejects.toThrow('already')
      await expect(service.assign(id, 'reviewer')).rejects.toThrow('already')
      await expect(service.escalate(id, { to: 'reviewer' })).rejects.toThrow('already')
      expect(await service.getDecision(id)).toBeNull()
    })

    it('refuses a review whose timeout has passed', async () => {
      const service = open(base)
      const before = await service.getQueueStats()
      const { id, expiresAt } = await service.requestReview({ ...params, timeout: 20 })
      expect(expiresAt).toBeInstanceOf(Date)
      await new Promise((resolve) => setTimeout(resolve, 40))
      await expect(decide(service, id)).rejects.toThrow('Request already timeout')
      await expect(service.updateStatus(id, 'in_progress')).rejects.toThrow('already')
      // Pollers see it too, although nothing ran at the deadline
      expect(await service.getRequest(id)).toMatchObject({ status: 'timeout' })
      const pending = await service.getQueue({ filters: { status: ['pending'] } })
      expect(pending.map((request) => request.id)).not.toContain(id)
      expect((await service.getQueueStats()).pending).toBe(before.pending)
    })

    it('accepts a review before its timeout, or without one', async () => {
      const service = open(base)
      for (const timeout of [60_000, 0, undefined, Infinity, Number.MAX_VALUE]) {
        const { id } = await service.requestReview({
          ...params,
          ...(timeout !== undefined && { timeout }),
        })
        expect(await decide(service, id)).toMatchObject({ requestId: id })
      }
    })
  })

  it.each([-1, NaN, '5'])('refuses the timeout %j', async (timeout) => {
    const request = { ...params, timeout: timeout as number }
    await expect(open(base).requestReview(request)).rejects.toThrow('Invalid timeout')
  })
})

describe('a session', () => {
  it('works again after its object resets, and repeats no call', async () => {
    const service = open(base)
    const { id } = await service.requestReview({ ...params, assignee: 'reviewer' })
    await runInDurableObject(owner(base), (_, state) => state.abort('deployed')).catch(() => {})

    const comment = (comments: string) =>
      service.addFeedback({ requestId: id, feedbackBy: 'reviewer', comments })
    await expect(comment('lost')).rejects.toThrow()
    await comment('kept')
    expect((await service.listFeedback(id)).map(({ comments }) => comments)).toEqual(['kept'])
  })
})

describe('an owner whose first read of storage fails', () => {
  it('reads again on the next call', async () => {
    const { id } = await open(base).requestReview(params)
    await runInDurableObject(owner(base), async (_, state) => {
      vi.spyOn(state.storage, 'list').mockRejectedValueOnce(new Error('storage is down'))
      const started = new HumanReviewStateDO(state, env)
      await expect(started.getRequest(id)).rejects.toThrow('storage is down')
      expect(await started.getRequest(id)).toMatchObject({ id })
    })
  })
})

describe('trusted scope', () => {
  const host = (scope?: unknown) =>
    new HumanReviewWorker(createExecutionContext(), { ...env, HUMAN_REVIEW_SCOPE: scope } as Env)

  it('refuses to connect without a complete configured scope', () => {
    expect(() => host().connect()).toThrow('missing_scope')
    expect(() => host({ tenant: 'one' }).connect()).toThrow('invalid_scope')
    expect(() => new HumanReviewServiceCore(env, undefined as never)).toThrow('missing_scope')
  })

  it('ignores a scope supplied by the caller', async () => {
    await open(second).requestReview(params)
    const worker = host(base)
    const connect = worker.connect.bind(worker) as (...args: unknown[]) => HumanReviewServiceCore
    const service = connect(second)
    expect(await service.getQueue({ scope: second } as never)).toEqual([])
    await service.requestReview({ ...params, metadata: { scope: second } })
    expect(await open(second).getQueue()).toHaveLength(1)
  })

  it('denies every operation on a held connection after access is revoked', async () => {
    let granted = true
    const held = new HumanReviewServiceCore(env, { scope: base, authorize: () => granted })
    const request = await held.requestReview(params)
    granted = false
    const operations = Object.getOwnPropertyNames(HumanReviewServiceCore.prototype).filter(
      (name) => name !== 'constructor'
    )
    expect(operations.length).toBeGreaterThanOrEqual(12)
    for (const name of operations) {
      const call = held[name as 'getRequest'].bind(held)
      await expect(call(request.id), name).rejects.toThrow('scope_denied')
    }
    expect(await open(base).getRequest(request.id)).toEqual(request)
  })
})

/**
 * Use a service within the object that it calls. A method that throws across RPC leaves the storage
 * open until the garbage collector runs, and then the test pool cannot reset it and stops the file.
 */
function inOwner(
  scope: Scope,
  use: (service: HumanReviewServiceCore) => Promise<void>
): Promise<void> {
  return runInDurableObject(owner(scope), (object) => {
    const owners = {
      idFromName: (name: string) => {
        expect(name).toBe(scopeName(scope))
        return name
      },
      get: () => object,
    }
    return use(
      new HumanReviewServiceCore({ HUMAN_REVIEW_STATE: owners } as unknown as Env, { scope })
    )
  })
}

describe('a review that is too large', () => {
  it('is named in the error and stays as it was', async () => {
    const scope = { ...base, branch: 'large' }
    await inOwner(scope, async (service) => {
      const text = 'x'.repeat(9_000_000)
      await expect(service.requestReview({ ...params, content: text })).rejects.toThrow(
        /The stored entry "review:req_[^"]+" would be too large/
      )
      expect(await service.getQueue()).toEqual([])
      const { id } = await service.requestReview(params)
      const large = `The stored entry "review:${id}" would be too large`
      await expect(
        service.addFeedback({ requestId: id, feedbackBy: 'one', comments: text })
      ).rejects.toThrow(large)
      await expect(service.approve(id, { decidedBy: 'one', comments: text })).rejects.toThrow(
        large.replace('review:', 'closed:')
      )
      expect(await service.getRequest(id)).toMatchObject({ status: 'pending' })
    })
    const [{ id }] = await open(scope).getQueue()
    expect(await restarted(scope, (state) => state.getRequest(id))).toMatchObject({
      status: 'pending',
    })
    expect(await open(scope).approve(id, { decidedBy: 'one' })).toMatchObject({
      decision: 'approved',
    })
  })
})
