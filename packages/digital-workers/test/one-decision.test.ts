/** Several answers can arrive at the same moment, and only one of them may count. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createHumanRequestProcessor,
  InMemoryRequestStore,
  type HumanRequest,
  type HumanRequestStore,
  type UpdateRequestData,
} from '../src/runtime.js'
import { createSlackTransport } from '../src/transports/slack.js'

const pause = () => new Promise((resolve) => setTimeout(resolve, 5))

/** A store over a network, which returns copies */
class RemoteStore implements HumanRequestStore {
  protected memory = new InMemoryRequestStore()
  protected async remote<T>(run: () => Promise<T>): Promise<T> {
    await pause()
    const result = structuredClone(await run())
    await pause()
    return result
  }
  create: HumanRequestStore['create'] = (data) => this.remote(() => this.memory.create(data))
  get = (id: string) => this.remote(() => this.memory.get(id))
  update = (id: string, data: UpdateRequestData) => this.remote(() => this.memory.update(id, data))
  findByExternalId = (id: string) => this.remote(() => this.memory.findByExternalId(id))
  listPending = () => this.remote(() => this.memory.listPending())
  listExpired = () => this.remote(() => this.memory.listExpired())
}

/** A store that checks and writes in one transaction */
class TransactionalStore extends RemoteStore {
  updatePending = (id: string, data: UpdateRequestData) =>
    this.remote(() => this.memory.updatePending(id, data))
}

const stores: Array<[string, () => HumanRequestStore]> = [
  ['InMemoryRequestStore', () => new InMemoryRequestStore()],
  ['a store without updatePending()', () => new RemoteStore()],
  ['a store with updatePending()', () => new TransactionalStore()],
]

async function setup(store: HumanRequestStore, timeout?: number) {
  const send = vi.fn(async () => Response.json({ ok: true, ts: '1.2', channel: 'C1' }))
  vi.stubGlobal('fetch', send)
  const slack = createSlackTransport({ botToken: 't', signingSecret: 's' })
  const onComplete = vi.fn()
  const onTimeout = vi.fn()
  const create = () =>
    createHumanRequestProcessor({
      store,
      transports: { slack },
      onComplete,
      onTimeout,
      notifyRequestor: true,
      checkIntervalMs: 2 ** 30,
    })
  const processor = create()
  processors.push(processor)
  const { requestId } = await processor.submitRequest({
    type: 'approval',
    target: '#ops',
    responders: ['UANN', 'UBOB'],
    content: 'Deploy',
    transport: 'slack',
    notifyChannel: '#log',
    ...(timeout !== undefined && { timeout }),
  })
  send.mockClear()
  const respond = (user: string, approved: boolean, by = processor) =>
    by.handleWebhook('slack', {
      type: 'approval_response',
      requestId: requestId!,
      approved,
      respondedBy: { id: user },
    })
  const another = () => {
    const other = create()
    processors.push(other)
    return other
  }
  return { store, processor, another, id: requestId!, respond, onComplete, onTimeout, send }
}

const processors: Array<{ destroy(): void }> = []
afterEach(() => {
  for (const processor of processors.splice(0)) processor.destroy()
  vi.unstubAllGlobals()
})

const recorded = async (store: HumanRequestStore, id: string): Promise<HumanRequest> =>
  structuredClone((await store.get(id))!)

describe.each(stores)('%s', (_name, create) => {
  it.each([true, false])('records one of two answers, when the first is %s', async (first) => {
    const { store, id, respond, onComplete, send } = await setup(create())
    const results = await Promise.all([respond('UANN', first), respond('UBOB', !first)])

    expect(results.filter(({ success }) => success)).toHaveLength(1)
    const lost = results.find(({ success }) => !success)
    expect(lost).toMatchObject({ requestId: id, error: expect.stringMatching(/'completed'/) })
    // The answer that was recorded is the one that was accepted and announced
    const approved = results[0]!.success ? first : !first
    expect(await recorded(store, id)).toMatchObject({ status: 'completed', result: { approved } })
    expect(onComplete).toHaveBeenCalledOnce()
    expect(onComplete.mock.calls[0]![0]).toMatchObject({ result: { approved } })
    expect(send).toHaveBeenCalledOnce()
  })

  it('either cancels or completes a request', async () => {
    const { store, id, processor, respond, onComplete } = await setup(create())
    const [answer, cancelled] = await Promise.all([
      respond('UANN', true),
      processor.cancelRequest(id),
    ])
    expect(answer.success).toBe(!cancelled.success)
    const { status, result } = await recorded(store, id)
    expect(status).toBe(answer.success ? 'completed' : 'cancelled')
    expect(result !== undefined).toBe(answer.success)
    expect(onComplete).toHaveBeenCalledTimes(answer.success ? 1 : 0)
  })

  it('reports one timeout', async () => {
    const { store, id, respond, onTimeout } = await setup(create(), 100)
    await new Promise((resolve) => setTimeout(resolve, 110))
    await Promise.all([respond('UANN', true), respond('UBOB', false)])
    expect((await recorded(store, id)).status).toBe('expired')
    expect(onTimeout).toHaveBeenCalledOnce()
  })
})

it('records one answer across processors that share a store with updatePending()', async () => {
  const { store, id, another, respond, onComplete } = await setup(new TransactionalStore())
  const results = await Promise.all([respond('UANN', true), respond('UBOB', false, another())])
  expect(results.filter(({ success }) => success)).toHaveLength(1)
  expect((await recorded(store, id)).result?.approved).toBe(results[0]!.success)
  expect(onComplete).toHaveBeenCalledOnce()
})

it('does not expire a request that was answered after the checker listed it', async () => {
  vi.useFakeTimers()
  try {
    const store = new InMemoryRequestStore()
    const { id, respond, onTimeout } = await setup(store)
    const stale = structuredClone((await store.get(id))!)
    store.listExpired = async () => {
      await respond('UANN', true)
      return [stale]
    }
    await vi.advanceTimersByTimeAsync(2 ** 30)
    expect((await store.get(id))?.status).toBe('completed')
    expect(onTimeout).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
  }
})

it('keeps an answer that arrives before Slack reports a failure', async () => {
  const store = new InMemoryRequestStore()
  const { processor, onComplete } = await setup(store)
  vi.stubGlobal('fetch', async () => {
    const [request] = await store.listPending()
    if (request) {
      await processor.handleWebhook('slack', {
        type: 'approval_response',
        requestId: request.id,
        approved: true,
        respondedBy: { id: 'UANN' },
      })
    }
    throw new Error('timeout')
  })
  await processor.cancelRequest((await store.listPending())[0]!.id)
  onComplete.mockClear()
  const { requestId } = await processor.submitRequest({
    type: 'approval',
    target: 'UANN',
    content: 'Deploy',
    transport: 'slack',
  })
  expect(onComplete).toHaveBeenCalledOnce()
  expect((await store.get(requestId!))?.status).toBe('completed')
})

it('accepts another answer after the store failed to write the first', async () => {
  const store = new RemoteStore()
  const { id, respond } = await setup(store)
  const { update } = store
  store.update = async () => {
    throw new Error('offline')
  }
  await expect(respond('UANN', true)).rejects.toThrow('offline')
  store.update = update
  expect(await respond('UBOB', false)).toMatchObject({ success: true })
  expect((await recorded(store, id)).result?.approved).toBe(false)
})
