/** setTimeout() runs after 1 ms when its delay is above 2^31 - 1, Infinity or NaN. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as AiFunctions from 'ai-functions'

const DAY = 24 * 60 * 60 * 1000
const model = vi.hoisted(() => ({ takes: 0 }))
vi.mock('ai-functions', async (importOriginal) => {
  const answer = async <T>(value: T) => {
    await new Promise((resolve) => setTimeout(resolve, model.takes))
    return value
  }
  return {
    ...(await importOriginal<typeof AiFunctions>()),
    generateObject: () => answer({ object: { result: 'done', steps: [], success: true } }),
    define: { agentic: () => ({ call: () => answer({ success: true }) }) },
  }
})

import { AgentMessageBus, requestFromAgent, type AgentMessage } from '../src/agent-comms.js'
import { browse } from '../src/browse.js'
import { doTask } from '../src/do.js'
import {
  createHumanRequestProcessor,
  InMemoryRequestStore,
  type HumanRequestStore,
  type ProcessorConfig,
} from '../src/runtime.js'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const LONG = [2 ** 31, Number.MAX_VALUE, Infinity]
const INVALID = [NaN, -1, -Infinity]

/** The value after some time, or 'waiting' */
async function after<T>(ms: number, promise: Promise<T>): Promise<T | 'waiting'> {
  let settled: { value: T } | { error: unknown } | undefined
  promise.then(
    (value) => (settled = { value }),
    (error) => (settled = { error })
  )
  await vi.advanceTimersByTimeAsync(ms)
  if (!settled) return 'waiting'
  if ('error' in settled) throw settled.error
  return settled.value
}

describe('HumanRequestProcessor', () => {
  /** A store without updatePending() that takes a minute to write */
  function setup(options: Partial<ProcessorConfig>) {
    const memory = new InMemoryRequestStore()
    const listExpired = vi.fn(() => memory.listExpired())
    const store: HumanRequestStore = {
      create: (data) => memory.create(data),
      get: (id) => memory.get(id),
      update: async (id, data) => {
        await new Promise((resolve) => setTimeout(resolve, 60_000))
        return memory.update(id, data)
      },
      findByExternalId: (id) => memory.findByExternalId(id),
      listPending: () => memory.listPending(),
      listExpired,
    }
    const slack = {
      sendApprovalRequest: async () => ({ success: true, transport: 'slack' }),
    } as unknown as NonNullable<ProcessorConfig['transports']['slack']>
    const processor = createHumanRequestProcessor({ store, transports: { slack }, ...options })
    const submit = (timeout?: number) =>
      processor.submitRequest({
        type: 'approval',
        target: 'UANN',
        content: 'Deploy',
        transport: 'slack',
        ...(timeout !== undefined && { timeout }),
      })
    const approve = (requestId: string) =>
      processor.handleWebhook('slack', {
        type: 'approval_response',
        requestId,
        approved: true,
        respondedBy: { id: 'UANN' },
      })
    return { memory, processor, listExpired, submit, approve }
  }

  it.each(LONG)('waits for the store with storeTimeoutMs %s', async (storeTimeoutMs) => {
    const { submit, approve } = setup({ storeTimeoutMs })
    const { requestId } = await submit()
    expect(await after(61_000, approve(requestId!))).toMatchObject({ success: true })
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(LONG)('does not check all the time with checkIntervalMs %s', async (checkIntervalMs) => {
    const { processor, listExpired } = setup({ checkIntervalMs, onTimeout: () => {} })
    await vi.advanceTimersByTimeAsync(1000)
    expect(listExpired).not.toHaveBeenCalled()
    processor.destroy()
  })

  it.each(INVALID)('refuses to start with a limit of %s', (ms) => {
    expect(() => setup({ storeTimeoutMs: ms })).toThrow(/storeTimeoutMs.*0 or more/)
    expect(() => setup({ checkIntervalMs: ms })).toThrow(/checkIntervalMs.*0 or more/)
  })

  it.each(LONG)('accepts a decision on a request with timeout %s', async (timeout) => {
    const { memory, submit, approve } = setup({ storeTimeoutMs: Infinity })
    const { requestId } = await submit(timeout)
    const { expiresAt } = (await memory.get(requestId!))!
    if (timeout === Infinity) expect(expiresAt).toBeUndefined()
    else expect(expiresAt!.getTime()).toBeGreaterThan(Date.now() + 24 * DAY)
    expect(await after(61_000, approve(requestId!))).toMatchObject({ success: true })
  })

  it.each(INVALID)('sends no request with timeout %s', async (timeout) => {
    const { memory, submit } = setup({})
    expect(await submit(timeout)).toEqual({
      success: false,
      error: expect.stringMatching(/timeout.*0 or more/),
    })
    expect(await memory.listPending()).toEqual([])
  })
})

describe('doTask() and browse()', () => {
  const calls: Array<[string, (timeout: number) => Promise<{ success: boolean }>]> = [
    ['doTask', (timeout) => doTask('Sort the list', { timeout })],
    ['browse', (timeout) => browse('https://example.com', 'Read the title', { timeout })],
  ]
  beforeEach(() => void (model.takes = 60_000))

  describe.each(calls)('%s()', (_, call) => {
    it.each(LONG)('waits for the model with timeout %s', async (timeout) => {
      expect(await after(61_000, call(timeout))).toMatchObject({ success: true })
      expect(vi.getTimerCount()).toBe(0)
    })

    it('still stops at a shorter timeout', async () => {
      const result = (await after(1000, call(1000))) as { success: boolean; error?: string }
      expect(result).toMatchObject({ success: false, error: expect.stringMatching(/timeout/) })
    })

    it.each(INVALID)('refuses timeout %s', async (timeout) => {
      await expect(call(timeout)).rejects.toThrow(/timeout.*0 or more/)
    })
  })

  it.each(INVALID)('refuses timeout %s before it asks a worker', async (timeout) => {
    const run = vi.fn()
    const worker = { id: 'w', name: 'W', type: 'agent', status: 'available', contacts: {} }
    const target = { ...worker, dispatch: { do: run } } as unknown as Parameters<typeof doTask>[0]
    await expect(doTask(target as never, 'Sort', { timeout })).rejects.toThrow(/0 or more/)
    expect(run).not.toHaveBeenCalled()
  })
})

describe('AgentMessageBus', () => {
  const message = (options: Partial<AgentMessage>): AgentMessage => ({
    id: 'm1',
    type: 'notification',
    sender: 'a',
    recipient: 'b',
    payload: {},
    timestamp: new Date(),
    ...options,
  })
  const handoff = (timeout: number) => ({
    id: 'h1',
    fromAgent: 'a',
    toAgent: 'b',
    context: {} as never,
    timestamp: new Date(),
    timeout,
  })

  it.each(LONG)('keeps a message with ttl %s', async (ttl) => {
    const bus = new AgentMessageBus()
    bus.subscribe('b', () => {})
    await bus.send(message({ ttl }))
    await vi.advanceTimersByTimeAsync(1000)
    expect(bus.getMessageStatus('m1')).toBe('delivered')
  })

  it.each(LONG)('keeps a handoff with timeout %s', async (timeout) => {
    const bus = new AgentMessageBus()
    bus.registerHandoff(handoff(timeout) as never)
    await vi.advanceTimersByTimeAsync(1000)
    expect(bus.getHandoffStatus('h1')).toBe('pending')
  })

  it.each(LONG)('waits for an answer with timeout %s', async (timeout) => {
    const bus = new AgentMessageBus()
    bus.subscribe('b', () => {})
    expect(await after(1000, requestFromAgent(bus, 'a', 'b', {}, { timeout }))).toBe('waiting')
  })

  it.each(INVALID)('refuses %s', async (ms) => {
    const bus = new AgentMessageBus()
    const handler = vi.fn()
    bus.subscribe('b', handler)
    expect(await bus.send(message({ ttl: ms }))).toMatchObject({
      status: 'failed',
      error: expect.stringMatching(/ttl.*0 or more/),
    })
    expect(() => bus.registerHandoff(handoff(ms) as never)).toThrow(/timeout.*0 or more/)
    await expect(requestFromAgent(bus, 'a', 'b', {}, { timeout: ms })).rejects.toThrow(/0 or more/)
    expect(handler).not.toHaveBeenCalled()
  })
})
