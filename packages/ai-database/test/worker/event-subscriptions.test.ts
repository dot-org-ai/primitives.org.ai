/** Subscriptions of DatabaseServiceCore, with handlers as Workers RPC passes them and without. */
// @ts-expect-error -- not declared for this program: see cloudflare-test.d.ts
import { RpcStub } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { noopLogger, setLogger } from '../../src/logger.js'
import { DatabaseServiceCore, type DatabaseEventHandler } from '../../src/worker.js'

/** A handler as it arrives over RPC */
const overRpc = (handler: DatabaseEventHandler) => new RpcStub(handler) as DatabaseEventHandler

describe('event subscriptions', () => {
  let namespace: string
  let writer: DatabaseServiceCore
  const connect = (authorize?: () => boolean | Promise<boolean>) =>
    new DatabaseServiceCore({ namespace, ...(authorize && { authorize }) })

  beforeEach(() => {
    vi.useFakeTimers()
    namespace = crypto.randomUUID()
    writer = connect()
  })
  afterEach(() => vi.useRealTimers())

  it('stops waiting for a handler over RPC that hangs, and ends its subscription', async () => {
    const hang = vi.fn(() => new Promise<void>(() => {}))
    const warn = vi.fn()
    setLogger({ ...noopLogger, warn })
    const print = vi.spyOn(console, 'warn')
    await connect().on('Post.*', overRpc(hang))

    const written = writer.create('Post', {}, 'one')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await written).toMatchObject({ $id: 'one' })

    await writer.create('Post', {}, 'two')
    expect(hang).toHaveBeenCalledOnce()
    expect(warn.mock.calls).toEqual([['Dropped an event handler that ran for 10000 ms']])
    expect(print).not.toHaveBeenCalled()
    print.mockRestore()
    setLogger(null)
  })

  it('waits 10 seconds in total, however many handlers over RPC hang', async () => {
    const hang = vi.fn(() => new Promise<void>(() => {}))
    // One service has a slow access check, which counts too
    const slow = connect(() => new Promise((resolve) => setTimeout(resolve, 4_000, true)))
    const subscribed = slow.on('Post.*', overRpc(hang))
    await vi.advanceTimersByTimeAsync(4_000)
    await subscribed
    for (let i = 0; i < 25; i++) await connect().on('Post.*', overRpc(hang))

    let done = false
    const emitted = writer.emit('Post.seen').then(() => (done = true))
    await vi.advanceTimersByTimeAsync(9_000)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1_500)
    expect(done).toBe(true)
    await emitted
    expect(hang).toHaveBeenCalledTimes(26)
  })

  it('waits for a local handler, as the memory provider does', async () => {
    let finish = () => {}
    await connect().on('Post.*', () => new Promise<void>((resolve) => (finish = resolve)))

    let done = false
    const emitted = writer.emit('Post.seen').then(() => (done = true))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(done).toBe(false)
    finish()
    await emitted
  })

  it.each([
    ['local', (handler: DatabaseEventHandler) => handler],
    ['remote', overRpc],
  ])('rejects emit() when a %s handler throws, and keeps the handler', async (_kind, pass) => {
    const fail = vi.fn(() => {
      throw new Error('handler failed')
    })
    await connect().on('Post.*', pass(fail))
    await expect(writer.emit('Post.seen')).rejects.toThrow('handler failed')
    await expect(writer.emit('Post.seen')).rejects.toThrow('handler failed')
  })

  it.each([
    ['local', (handler: DatabaseEventHandler) => handler],
    ['remote', overRpc],
  ])('skips a %s handler that is removed during its access check', async (_kind, pass) => {
    let grant = (_allowed: boolean) => {}
    let slow = false
    const reader = connect(() =>
      slow ? new Promise<boolean>((resolve) => (grant = resolve)) : true
    )
    const heard = vi.fn()
    const id = await reader.on('Post.*', pass(heard))

    slow = true
    const emitted = writer.emit('Post.seen')
    await vi.advanceTimersByTimeAsync(1)
    reader.unsubscribe(id)
    grant(true)
    await emitted
    expect(heard).not.toHaveBeenCalled()
  })

  it('keeps no duplicate of a handler with an invalid pattern', async () => {
    const dup = vi.fn()
    const handler = Object.assign(() => {}, { dup, [Symbol.dispose]: () => {} })
    await expect(connect().on('', handler)).rejects.toThrow()
    expect(dup).not.toHaveBeenCalled()
  })

  it('ends the subscriptions of a service that its caller releases', async () => {
    const heard = vi.fn()
    const reader = connect()
    await reader.on('Post.*', overRpc(heard))
    reader[Symbol.dispose]()
    await writer.emit('Post.seen')
    expect(heard).not.toHaveBeenCalled()
  })

  describe('from another request', () => {
    /** Works until `foreign` is set, then throws as a stub of another request does */
    function subscriber() {
      const state = { foreign: false, disposed: 0 }
      const heard = vi.fn()
      const use = <T>(result: () => T) => {
        if (state.foreign) throw new Error('Cannot perform I/O on behalf of a different request')
        return result()
      }
      const stub = (): DatabaseEventHandler =>
        Object.assign(() => use(() => heard()), {
          dup: () => use(stub),
          [Symbol.dispose]: () => void state.disposed++,
        })
      return { state, heard, handler: stub() }
    }

    it('skips a session that is alive, and keeps its subscription', async () => {
      const { state, heard, handler } = subscriber()
      await connect().on('Post.*', handler)
      state.foreign = true
      await vi.advanceTimersByTimeAsync(60_000)
      await writer.create('Post', {}, 'one')
      expect(heard).not.toHaveBeenCalled()
      state.foreign = false
      await writer.emit('Post.seen')
      expect(heard).toHaveBeenCalledOnce()
    })

    it.each([
      ['write', () => writer.create('Post', {}, 'one')],
      [
        'subscription',
        () =>
          writer.on(
            'Comment.*',
            overRpc(() => {})
          ),
      ],
    ])('ends the subscription of a session that is over at the next %s', async (_next, act) => {
      const { state, heard, handler } = subscriber()
      await connect().on('Post.*', handler)
      const before = state.disposed
      // The timers of a request stop with it
      vi.clearAllTimers()
      state.foreign = true
      vi.setSystemTime(Date.now() + 11_000)
      await act()
      expect(state.disposed).toBe(before + 1)

      state.foreign = false
      await writer.emit('Post.seen')
      expect(heard).not.toHaveBeenCalled()
    })
  })
})
