import { setup as setupMachine } from 'xstate'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createDurableObjectStateMachineStorage,
  StateMachineDurableObject,
} from '../src/state-machine/durable-object-adapter.js'
import type { RunnableMachine } from '../src/state-machine/runtime.js'
import { createFakeDurableObjectStorage } from './helpers/fake-durable-object-storage.js'

const armedMachine: RunnableMachine = {
  initial: 'armed',
  states: {
    armed: {
      after: { 50: 'fired' },
      on: {
        KEEP: 'armed',
        RESET: { target: 'armed', reenter: true },
        CANCEL: 'idle',
        WATCH: 'watching',
      },
    },
    watching: {
      after: {
        10: { guard: () => false, target: 'fired' },
        20: { actions: () => undefined },
      },
      on: { KEEP: 'watching', RESET: { target: 'watching', reenter: true } },
    },
    fired: {},
    idle: {},
  },
}

function setup(machine: RunnableMachine = armedMachine) {
  class TestMachine extends StateMachineDurableObject {
    protected describeMachine() {
      return { machineId: 'test', machine }
    }
  }
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1000)
  const storage = createFakeDurableObjectStorage()
  let host = new TestMachine({ storage }, {})
  return {
    clock,
    storage,
    adapter: createDurableObjectStateMachineStorage(storage),
    restart() {
      host = new TestMachine({ storage }, {})
    },
    async alarm() {
      await storage.deleteAlarm()
      await host.alarm()
    },
    async state() {
      const response = await host.fetch(new Request('https://do/'))
      return ((await response.json()) as { state: string }).state
    },
    send(type: string) {
      return host.fetch(
        new Request('https://do/', { method: 'POST', body: JSON.stringify({ type }) })
      )
    },
  }
}

describe('StateMachineDurableObject recovery', () => {
  afterEach(() => vi.restoreAllMocks())

  it('restores the resolved deadline for a named XState delay', async () => {
    const machine = setupMachine({ delays: { short: 50 } }).createMachine({
      initial: 'armed',
      states: { armed: { after: { short: 'done' } }, done: { type: 'final' } },
    })
    const { state, storage, restart, clock } = setup(machine)
    expect(await state()).toBe('armed')
    expect(await storage.getAlarm()).toBe(1050)
    clock.mockReturnValue(1050)
    restart()
    expect(await state()).toBe('done')
    expect(await storage.getAlarm()).toBeNull()
  })

  it('applies concurrent requests to one actor during a cold start', async () => {
    const { send, state, adapter, restart } = setup({
      initial: 'a',
      states: { a: { on: { GO: 'b' } }, b: { on: { GO: 'c' } }, c: {} },
    })
    await Promise.all([send('GO'), send('GO')])
    restart()
    expect(await state()).toBe('c')
    expect((await adapter.getEvents('test')).map((row) => row.type)).toEqual(['GO', 'GO'])
  })

  it('clears root delays on completion and keeps them cleared after restart', async () => {
    const { clock, storage, state, send, restart, adapter } = setup({
      initial: 'A',
      after: { 50: '.C' },
      states: { A: { on: { GO: 'B' } }, B: { type: 'final' }, C: {} },
    })
    await state()
    expect(await storage.getAlarm()).toBe(1050)
    await send('GO')
    expect(await storage.getAlarm()).toBeNull()
    restart()
    clock.mockReturnValue(1051)
    expect(await state()).toBe('B')
    expect(await adapter.getTimers('test')).toEqual([])
    expect(await storage.getAlarm()).toBeNull()
  })

  it.each(['pending', 'consumed'])(
    'replaces the %s delay with the next state in one transaction',
    async (mode) => {
      const { clock, storage, state, send, restart, adapter } = setup({
        initial: 'A',
        states: {
          A: { after: { 50: { actions: () => undefined } }, on: { GO: 'B' } },
          B: { after: { 10: 'C' } },
          C: {},
        },
      })
      await state()
      if (mode === 'consumed') {
        clock.mockReturnValue(1050)
        await state()
      }
      const deadline = Date.now() + 10
      const seq = (await adapter.getEvents('test')).length
      const writes = vi.spyOn(storage, 'put')
      const transactions = vi.spyOn(storage, 'transaction')
      await send('GO')
      expect(transactions).toHaveBeenCalledTimes(1)
      expect(writes.mock.calls.flatMap(([entries]) => Object.keys(entries))).toEqual([
        'sm:test:snapshot',
        'sm:test:event-count',
        'sm:test:event:' + String(seq).padStart(10, '0'),
      ])
      expect((await adapter.getEvents('test')).at(-1)?.type).toBe('GO')
      expect(await adapter.getSnapshot('test')).toMatchObject({ value: 'B' })
      expect(await adapter.getTimers('test')).toMatchObject([{ fireAt: deadline }])
      restart()
      clock.mockReturnValue(deadline - 1)
      expect(await state()).toBe('B')
      expect(await storage.getAlarm()).toBe(deadline)
      clock.mockReturnValue(deadline)
      expect(await state()).toBe('C')
    }
  )

  it('migrates a legacy snapshot and timer list without extending the deadline', async () => {
    const { clock, storage, state, restart, adapter } = setup()
    expect(await state()).toBe('armed')
    const timers = await adapter.getTimers('test')
    await storage.put({ 'sm:test:snapshot': await adapter.getSnapshot('test') })
    await storage.put({ 'sm:test:timers': timers })
    const legacy = { seq: 0, type: 'KEEP', timestamp: 1000, event: { type: 'KEEP' } }
    await storage.put({ 'sm:test:events': [legacy] })
    await storage.deleteAlarm()
    restart()
    clock.mockReturnValue(1040)
    expect(await state()).toBe('armed')
    expect(await storage.getAlarm()).toBe(1050)
    await storage.put({ 'sm:test:timers': [], 'sm:test:events': [] })
    restart()
    clock.mockReturnValue(1050)
    expect(await state()).toBe('fired')
    expect(await adapter.getEvents('test')).toEqual([legacy, expect.objectContaining({ seq: 1 })])
  })

  it.each(['same', 'new'])('repairs interrupted alarm setup on the %s host', async (mode) => {
    const { clock, storage, state, restart } = setup()
    vi.spyOn(storage, 'setAlarm').mockRejectedValueOnce(new Error('alarm failed'))
    await expect(state()).rejects.toThrow('alarm failed')
    expect(await storage.getAlarm()).toBeNull()

    if (mode === 'new') restart()
    clock.mockReturnValue(1030)
    expect(await state()).toBe('armed')
    expect(await storage.getAlarm()).toBe(1050)
  })

  it.each<[string, (snapshot: unknown) => object]>([
    ['in the place of today', (snapshot) => ({ form: 2, snapshot, timers: [] })],
    ['without anything else', () => ({ form: 2 })],
    ['beside a status', () => ({ form: 2, status: 'active' })],
  ])('refuses the state of a later form %s, and writes nothing', async (_, create) => {
    const { storage, state, send, alarm, restart, adapter } = setup()
    await send('KEEP')
    const key = 'sm:test:snapshot'
    const stored = create(await adapter.getSnapshot('test'))
    await storage.put({ [key]: stored })
    restart()
    const put = vi.spyOn(storage, 'put')
    const transaction = vi.spyOn(storage, 'transaction')
    const message = /machine test .* form 2.* Update ai-workflows/
    for (const call of [
      state,
      () => send('CANCEL'),
      alarm,
      () => adapter.getSnapshot('test'),
      () => adapter.getEvents('test'),
      () => adapter.setSnapshot('test', { status: 'active' } as never),
      () => adapter.appendEvent('test', { type: 'KEEP' }),
    ])
      await expect(call()).rejects.toThrow(message)
    expect(put).not.toHaveBeenCalled()
    expect(transaction).not.toHaveBeenCalled()
    expect((await storage.get([key])).get(key)).toEqual(stored)
  })

  it('repairs a stale alarm after an interrupted reentry on the same host', async () => {
    const { clock, storage, state, send } = setup()
    await state()
    clock.mockReturnValue(1030)
    vi.spyOn(storage, 'setAlarm').mockRejectedValueOnce(new Error('alarm failed'))
    await expect(send('RESET')).rejects.toThrow('alarm failed')
    expect(await storage.getAlarm()).toBe(1050)
    clock.mockReturnValue(1040)
    expect(await state()).toBe('armed')
    expect(await storage.getAlarm()).toBe(1080)
  })

  it.each(['active', 'resumed'])('resets the %s deadline only on reentry', async (mode) => {
    const { clock, storage, state, send, restart } = setup()
    await state()
    if (mode === 'resumed') restart()
    clock.mockReturnValue(1030)
    await send('KEEP')
    expect(await storage.getAlarm()).toBe(1050)
    await send('RESET')
    expect(await storage.getAlarm()).toBe(1080)
    clock.mockReturnValue(1050)
    expect(await state()).toBe('armed')
    clock.mockReturnValue(1080)
    expect(await state()).toBe('fired')
  })

  it.each(['same', 'new'])(
    'retries a failed checkpoint on the %s host without advancing twice',
    async (mode) => {
      const { storage, state, send, restart, adapter } = setup({
        initial: 'a',
        states: { a: { on: { GO: 'b' } }, b: { on: { GO: 'c' } }, c: {} },
      })
      expect(await state()).toBe('a')
      vi.spyOn(storage, 'put').mockRejectedValueOnce(new Error('checkpoint failed'))
      await expect(send('GO')).rejects.toThrow('checkpoint failed')
      if (mode === 'new') restart()
      expect(await state()).toBe('a')
      expect(await adapter.getEvents('test')).toEqual([])
      expect((await send('GO')).ok).toBe(true)
      expect(await state()).toBe('b')
      expect(await adapter.getEvents('test')).toMatchObject([{ type: 'GO' }])
    }
  )

  it.each(['alarm', 'late cancellation'])(
    'retries a failed checkpoint exactly once on the next %s',
    async (retry) => {
      const { clock, storage, state, send, alarm, adapter, restart } = setup()
      await state()
      clock.mockReturnValue(1050)
      vi.spyOn(storage, 'put').mockRejectedValueOnce(new Error('checkpoint failed'))
      await expect(alarm()).rejects.toThrow('checkpoint failed')
      expect(await adapter.getEvents('test')).toEqual([])
      expect(await adapter.getTimers('test')).toMatchObject([{ fireAt: 1050 }])

      clock.mockReturnValue(1051)
      if (retry === 'alarm') {
        restart()
        await alarm()
      } else {
        await send('CANCEL')
      }
      expect(await state()).toBe('fired')
      expect(await adapter.getTimers('test')).toEqual([])
      expect(await storage.getAlarm()).toBeNull()
      expect((await adapter.getEvents('test')).map(({ type }) => type)).toEqual([
        expect.stringContaining('xstate.after.50.'),
        ...(retry === 'alarm' ? [] : ['CANCEL']),
      ])
    }
  )

  it('consumes guarded and targetless delays once per entry, including across restarts', async () => {
    const { clock, storage, state, send, alarm, restart, adapter } = setup()
    await send('WATCH')
    clock.mockReturnValue(1010)
    await alarm()
    restart()
    expect(await state()).toBe('watching')
    expect(await storage.getAlarm()).toBe(1020)
    clock.mockReturnValue(1020)
    await alarm()
    await send('KEEP')
    expect(await storage.getAlarm()).toBeNull()

    restart()
    clock.mockReturnValue(1100)
    expect(await state()).toBe('watching')
    expect(await storage.getAlarm()).toBeNull()
    const events = await adapter.getEvents('test')
    expect(events.map((e) => e.type)).toEqual([
      'WATCH',
      expect.stringContaining('xstate.after.10.'),
      expect.stringContaining('xstate.after.20.'),
      'KEEP',
    ])
    await send('RESET')
    expect(await storage.getAlarm()).toBe(1110)
  })
})
