/** setTimeout() runs after 1 ms when its delay is above 2^31 - 1, Infinity or NaN. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildEscalatedItem } from '../src/escalation-engine.js'
import { Human, InMemoryHumanStore, EnhancedInMemoryStore } from '../src/index.js'
import { LifecycleStoreMemory } from '../src/lifecycle-store-memory.js'
import { personAsWorker } from '../src/person-worker.js'
import {
  ExponentialBackoff,
  HumanCircuitBreaker,
  SLATracker,
  withRetry,
} from '../src/timeout-retry.js'
import { createWebhookRegistry } from '../src/webhooks.js'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const LONG = [2 ** 31, Number.MAX_VALUE, Infinity]
const INVALID = [NaN, -1, -Infinity]
const REFUSED = /0 or more/

describe('withRetry()', () => {
  it.each(LONG)('waits before it tries again with a delay of %s', async (baseDelayMs) => {
    const operation = vi.fn().mockRejectedValue(new Error('busy'))
    withRetry(operation, { maxRetries: 3, backoff: { baseDelayMs } }).catch(() => {})
    await vi.advanceTimersByTimeAsync(1000)
    expect(operation).toHaveBeenCalledOnce()
  })

  it.each(INVALID)('refuses a delay of %s', (ms) => {
    expect(() => new ExponentialBackoff({ baseDelayMs: ms })).toThrow(REFUSED)
    expect(() => new ExponentialBackoff({ baseDelayMs: 1, maxDelayMs: ms })).toThrow(REFUSED)
  })
})

describe('webhooks', () => {
  const event = { id: 'e1', type: 'request.created', timestamp: new Date(), data: {} } as const
  const setup = (status: number, options = {}) => {
    const send = vi.fn(async () => new Response('', { status }))
    vi.stubGlobal('fetch', send)
    const registry = createWebhookRegistry(options)
    const { id } = registry.register({
      url: 'https://example.com/hook',
      secret: 'test-secret',
      events: ['request.created'],
      enabled: true,
    })
    return { send, registry, id }
  }

  it.each(LONG)('waits before it tries again with a delay of %s', async (delay) => {
    const { send, registry, id } = setup(500)
    const options = { maxRetries: 3, initialDelayMs: delay, maxDelayMs: delay }
    registry.deliverWithRetry(id, event, options).catch(() => {})
    await vi.advanceTimersByTimeAsync(1000)
    expect(send).toHaveBeenCalledOnce()
  })

  it.each(LONG)('keeps a batch open with batchWindowMs %s', async (batchWindowMs) => {
    const { send, registry } = setup(200, { batchingEnabled: true, batchWindowMs })
    await registry.emit('request.created', {})
    await vi.advanceTimersByTimeAsync(1000)
    expect(send).not.toHaveBeenCalled()
    await registry.flush()
    expect(send).toHaveBeenCalledOnce()
  })

  it.each(INVALID)('refuses %s', async (ms) => {
    const { send, registry, id } = setup(500)
    expect(() => createWebhookRegistry({ batchWindowMs: ms })).toThrow(REFUSED)
    for (const delays of [
      { initialDelayMs: ms, maxDelayMs: 1 },
      { initialDelayMs: 1, maxDelayMs: ms },
    ]) {
      const delivery = registry.deliverWithRetry(id, event, { maxRetries: 1, ...delays })
      await expect(delivery).rejects.toThrow(REFUSED)
    }
    expect(send).not.toHaveBeenCalled()
  })
})

describe('EnhancedInMemoryStore', () => {
  it.each(LONG)('does not check all the time with an interval of %s', async (ms) => {
    const store = new EnhancedInMemoryStore({ checkExpirationInterval: ms })
    const check = vi.spyOn(store as unknown as { checkExpirations(): void }, 'checkExpirations')
    await vi.advanceTimersByTimeAsync(1000)
    expect(check).not.toHaveBeenCalled()
    vi.clearAllTimers()
  })

  it('refuses an interval of NaN', () => {
    expect(() => new EnhancedInMemoryStore({ checkExpirationInterval: NaN })).toThrow(REFUSED)
  })
})

describe('Human', () => {
  const ask = (human: Human, timeout?: number) =>
    human.ask({ title: 'Pay', question: 'Pay?', assignee: 'ann', timeout } as never)

  it.each(LONG)('waits for an answer with timeout %s', async (timeout) => {
    const store = new InMemoryHumanStore()
    // The default applies only to a request without its own timeout
    const human = new Human({ store, defaultTimeout: 1000 })
    const settled = vi.fn()
    ask(human, timeout).then(settled, settled)
    await vi.advanceTimersByTimeAsync(5000)
    expect(settled).not.toHaveBeenCalled()
    const [request] = await store.list()
    // A database may not be able to store Infinity
    if (timeout === Infinity) expect(request!.timeout).toBe(0)
    await human.completeRequest(request!.id, { answer: 'yes' } as never)
    await vi.advanceTimersByTimeAsync(1000)
    expect(settled).toHaveBeenCalledWith({ answer: 'yes' })
  })

  it.each(INVALID)('refuses timeout %s', async (timeout) => {
    const store = new InMemoryHumanStore()
    expect(() => new Human({ defaultTimeout: timeout })).toThrow(REFUSED)
    await expect(ask(new Human({ store }), timeout)).rejects.toThrow(REFUSED)
    expect(await store.list()).toEqual([])
  })
})

describe('personAsWorker()', () => {
  const setup = (slaMs = 500) => {
    const store = new LifecycleStoreMemory()
    const answer = () => vi.setSystemTime(Date.now() + 1000)
    const worker = personAsWorker(
      { id: 'ann', name: 'Ann' },
      {
        store,
        slaMs,
        resolve: async () => (answer(), 'yes'),
        approveResolver: async () => (answer(), { approved: true }),
      }
    )
    return { store, worker: worker.dispatch! }
  }

  it.each(LONG)('accepts an answer with timeout %s', async (timeout) => {
    const { store, worker } = setup()
    expect((await worker.approve!({ request: 'Pay', timeout })).approved).toBe(true)
    expect((await worker.ask({ question: 'Pay?', timeout })).answer).toBe('yes')
    for (const { slaDeadline, expiresAt } of await store.list()) {
      expect(slaDeadline!.getTime()).toBeGreaterThan(0)
      if (timeout === Infinity) expect(expiresAt).toBeUndefined()
      else expect(expiresAt!.getTime()).toBeGreaterThan(Date.now())
    }
  })

  it.each(LONG)('keeps a valid SLA date with slaMs %s, also after an escalation', async (slaMs) => {
    const { store, worker } = setup(slaMs)
    await worker.ask({ question: 'Pay?' })
    const [item] = await store.list()
    expect(item!.slaDeadline.getTime()).toBeGreaterThan(Date.now())
    const escalated = buildEscalatedItem(item!, 'bob', new Date())
    expect(escalated.slaDeadline.getTime()).toBeGreaterThan(Date.now())
  })

  it.each(INVALID)('refuses %s', async (ms) => {
    const { store, worker } = setup()
    expect(() => setup(ms)).toThrow(REFUSED)
    await expect(worker.approve!({ request: 'Pay', timeout: ms })).rejects.toThrow(REFUSED)
    await expect(worker.ask({ question: 'Pay?', timeout: ms })).rejects.toThrow(REFUSED)
    expect(await store.list()).toEqual([])
  })
})

describe('SLATracker and HumanCircuitBreaker', () => {
  it.each(LONG)('gives a valid deadline for deadlineMs %s', (deadlineMs) => {
    const tracker = new SLATracker({ deadlineMs })
    expect(tracker.track('r1').deadline.getTime()).toBeGreaterThan(Date.now())
    expect(tracker.getRemainingTime('r1')).toBeGreaterThan(0)
    expect(tracker.isViolated('r1')).toBe(false)
    tracker.destroy()
  })

  it.each(INVALID)('refuse %s', (ms) => {
    expect(() => new SLATracker({ deadlineMs: ms })).toThrow(REFUSED)
    expect(() => new SLATracker({ warningThresholdMs: ms })).toThrow(REFUSED)
    const tier = { deadlineMs: ms }
    const tiers = { critical: tier, high: tier, normal: tier, low: tier }
    expect(() => new SLATracker({ tiers })).toThrow(REFUSED)
    const config = { failureThreshold: 1, resetTimeoutMs: ms }
    expect(() => new HumanCircuitBreaker(config)).toThrow(REFUSED)
    vi.clearAllTimers()
  })
})
