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
    'replaces the %s delay with the next state in one write',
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
      const put = storage.put
      const writes = vi.spyOn(storage, 'put').mockImplementation(async (key, value) => {
        if (key === 'sm:test:timers') throw new Error('split write')
        await put(key, value)
      })
      await send('GO')
      expect(writes.mock.calls.map(([key]) => key)).toEqual(['sm:test:events', 'sm:test:snapshot'])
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
    await storage.put('sm:test:snapshot', await adapter.getSnapshot('test'))
    await storage.put('sm:test:timers', timers)
    await storage.deleteAlarm()
    restart()
    clock.mockReturnValue(1040)
    expect(await state()).toBe('armed')
    expect(await storage.getAlarm()).toBe(1050)
    await storage.put('sm:test:timers', [])
    restart()
    clock.mockReturnValue(1050)
    expect(await state()).toBe('fired')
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
    'retries a failed event append on the %s host without advancing twice',
    async (mode) => {
      const { storage, state, send, restart, adapter } = setup({
        initial: 'a',
        states: { a: { on: { GO: 'b' } }, b: { on: { GO: 'c' } }, c: {} },
      })
      expect(await state()).toBe('a')
      vi.spyOn(storage, 'put').mockRejectedValueOnce(new Error('append failed'))
      await expect(send('GO')).rejects.toThrow('append failed')
      if (mode === 'new') restart()
      expect(await state()).toBe('a')
      expect(await adapter.getEvents('test')).toEqual([])
      expect((await send('GO')).ok).toBe(true)
      expect(await state()).toBe('b')
      expect(await adapter.getEvents('test')).toMatchObject([{ type: 'GO' }])
    }
  )

  it('retains an overdue timer when logging its event fails', async () => {
    const { clock, storage, state, alarm, restart, adapter } = setup()
    await state()
    clock.mockReturnValue(1050)
    vi.spyOn(storage, 'put').mockRejectedValueOnce(new Error('append failed'))
    await expect(alarm()).rejects.toThrow('append failed')
    expect(await adapter.getTimers('test')).toMatchObject([{ fireAt: 1050 }])
    expect(await adapter.getEvents('test')).toEqual([])
    restart()
    await alarm()
    expect(await state()).toBe('fired')
    expect(await adapter.getTimers('test')).toEqual([])
    expect(await adapter.getEvents('test')).toHaveLength(1)
  })

  it('retries the original deadline before a late cancellation after a failed snapshot', async () => {
    const { clock, storage, state, send, alarm, adapter } = setup()
    await state()
    clock.mockReturnValue(1050)
    const put = storage.put
    const fault = vi.spyOn(storage, 'put').mockImplementation(async (key, value) => {
      if (key === 'sm:test:snapshot') throw new Error('snapshot failed')
      await put(key, value)
    })
    await expect(alarm()).rejects.toThrow('snapshot failed')
    fault.mockRestore()
    expect(await adapter.getTimers('test')).toMatchObject([{ fireAt: 1050 }])
    clock.mockReturnValue(1051)
    await send('CANCEL')
    expect(await state()).toBe('fired')
    expect(await storage.getAlarm()).toBeNull()
  })

  it('consumes guarded and targetless delays once per entry, including across restarts', async () => {
    const { clock, storage, state, send, alarm, restart } = setup()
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
    const events = await storage.get<{ type: string }[]>('sm:test:events')
    expect(events?.map((e) => e.type)).toEqual([
      'WATCH',
      expect.stringContaining('xstate.after.10.'),
      expect.stringContaining('xstate.after.20.'),
      'KEEP',
    ])
    await send('RESET')
    expect(await storage.getAlarm()).toBe(1110)
  })
})
