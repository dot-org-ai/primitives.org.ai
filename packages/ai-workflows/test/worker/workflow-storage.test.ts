/** How WorkflowStateDO stores workflows. workflow-restart.test.ts covers real restarts. */
import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { accepted } from 'digital-objects/scope'
import { setCronConverter } from '../../src/every.js'
import { HostedWorkflow, MAX_HISTORY, WorkflowStore } from '../../src/worker/hosted-workflow.js'
import { WorkflowServiceCore } from '../../src/worker.js'
import type { WorkflowStateDO } from '../../src/worker.js'

const owners = (env as unknown as { WORKFLOW_STATE: DurableObjectNamespace<WorkflowStateDO> })
  .WORKFLOW_STATE

/** A second service on the same storage sees only what was stored, like one after a restart. */
function open(storage: DurableObjectStorage) {
  const workflows = new WorkflowStore(storage)
  const service = new WorkflowServiceCore(undefined, { workflows, Entry: HostedWorkflow })
  return { workflows, service }
}

let objects = 0
const inObject = <T>(use: (storage: DurableObjectStorage, object: WorkflowStateDO) => Promise<T>) =>
  runInDurableObject(owners.get(owners.idFromName(`storage-${objects++}`)), (object, state) =>
    use(state.storage, object)
  )

/** A store that records the prefixes and keys it reads */
const watch = (storage: DurableObjectStorage) => {
  const reads: string[] = []
  /** The keys, and how many reads came before each */
  const writes: [key: string, reads: number][] = []
  /** Keys that cannot be written */
  const full = new Set<string>()
  const { kv } = storage
  const watched = {
    kv: {
      get: (key: string) => (reads.push(key), kv.get(key)),
      list: (options: SyncKvListOptions) => (reads.push(options.prefix ?? ''), kv.list(options)),
      put: (key: string, value: unknown) => {
        if (full.has(key)) throw new Error('no room')
        writes.push([key, reads.length])
        kv.put(key, value)
      },
      delete: kv.delete.bind(kv),
    },
    transactionSync: storage.transactionSync.bind(storage),
    setAlarm: storage.setAlarm.bind(storage),
    deleteAlarm: storage.deleteAlarm.bind(storage),
  }
  const opened = open(watched as unknown as DurableObjectStorage)
  reads.length = 0
  return { ...opened, reads, writes, full }
}

/** Close to the 2 MB limit of a stored value */
const LARGE = 'x'.repeat(1_900_000)
const names = (history: readonly { name: string }[]) => history.map(({ name }) => name)

afterEach(() => vi.restoreAllMocks())

describe('a change', () => {
  it('is refused as a whole when a part cannot be stored', () =>
    inObject(async (storage, object) => {
      const call = async (name: string, ...args: unknown[]) =>
        accepted(await object.call(name as 'create', args)) as any
      const small = await call('create', 'small')
      const large = await call('create', 'large')
      await call('setState', large.id, 'a', LARGE)
      await expect(call('setState', large.id, 'b', LARGE)).rejects.toThrow(
        `The stored entry "workflow:${large.id}" would be too large`
      )
      await expect(call('emitToAll', 'Order.placed', LARGE + LARGE)).rejects.toThrow(
        /The stored entry "history:[^"]+" would be too large/
      )

      {
        const { service } = open(storage)
        expect(service.hasValue(large.id, 'b')).toBe(false)
        expect(service.getEventHistory(small.id)).toEqual([])
      }
      // The object itself went back too
      expect(await call('hasValue', large.id, 'b')).toBe(false)
      expect(await call('getMetrics', small.id)).toMatchObject({ eventsEmitted: 0 })
    }))

  it('refuses a function, which has no meaning after a restart', () =>
    inObject(async (_, object) => {
      const { id } = accepted(await object.call('create', [])) as { id: string }
      const answer = await object.call('setState', [id, 'callback', () => {}])
      expect(answer).toHaveProperty('denied')
      expect(await object.call('hasValue', [id, 'callback'])).toEqual({ value: false })
    }))

  it('that only reads writes nothing', () =>
    inObject(async (storage, object) => {
      const { id } = accepted(await object.call('create', [])) as { id: string }
      const write = vi.spyOn(storage, 'transactionSync')
      await object.call('getState', [id])
      await object.call('getAll', [])
      expect(write).not.toHaveBeenCalled()
    }))

  it('is stored when another change ends while it waits for the converter', () =>
    inObject(async (storage) => {
      const { workflows, service } = open(storage)
      setCronConverter(() => Promise.reject(new Error('offline')))
      const { id } = await workflows.change(() =>
        service.createFromDefinition({
          name: 'report',
          schedules: [{ type: 'natural', description: 'at the end of the quarter' }],
        })
      )
      await workflows.change(() => service.start(id))
      await workflows.runDue()
      expect(service.getErrors(id)).toMatchObject([{ schedule: 'at the end of the quarter' }])

      let answer = (_: string) => {}
      setCronConverter(() => new Promise((resolve) => (answer = resolve)))
      // A failure from before a restart can be retried after it
      const second = open(storage)
      const retry = second.workflows.change(() => second.service.retry(id))
      await second.workflows.change(() => second.service.setState(id, 'other', 1))
      answer('0 0 1 */3 *')
      expect(await retry).toEqual({ success: true })
      expect(open(storage).service.getErrors(id)).toMatchObject([{ resolved: true }])
      expect(await storage.getAlarm()).toBeGreaterThan(Date.now())
    }))
})

describe('a retry that waits for the converter', () => {
  const failed = async (storage: DurableObjectStorage) => {
    const { workflows, service } = open(storage)
    setCronConverter(() => Promise.reject(new Error('offline')))
    const definition = {
      name: 'report',
      schedules: [{ type: 'natural' as const, description: 'at the end of the quarter' }],
    }
    const { id } = await workflows.change(() => service.createFromDefinition(definition))
    await workflows.change(() => service.start(id))
    await workflows.runDue()
    let settle!: { resolve: (cron: string) => void; reject: (error: Error) => void }
    setCronConverter(() => new Promise((resolve, reject) => (settle = { resolve, reject })))
    const retry = () => workflows.change(() => service.retry(id))
    return { workflows, service, id, retry, settle: () => settle }
  }

  it('can be repeated if it cannot be stored', () =>
    inObject(async (storage) => {
      const { workflows, service, id, retry, settle } = await failed(storage)
      const first = retry()
      await workflows.change(() => service.setState(id, 'other', 1))
      // Another process ends here and starts again: the failure is still there
      setCronConverter(async () => '0 0 1 1 *')
      const later = open(storage)
      expect(await later.service.retry(id)).toEqual({ success: true })

      vi.spyOn(storage, 'transactionSync').mockImplementationOnce(() => {
        throw new Error('disk full')
      })
      settle().resolve('0 0 1 */3 *')
      await expect(first).rejects.toThrow('disk full')
      expect(service.getErrors(id)).toMatchObject([{ resolved: false }])
      expect(await retry()).toEqual({ success: true })
      expect(open(storage).service.getErrors(id)).toMatchObject([{ resolved: true }])
      expect(await retry()).toMatchObject({ success: false })
    }))

  it.each([true, false])('is recorded when another call is refused, success %j', (success) =>
    inObject(async (storage) => {
      const { workflows, service, id, retry, settle } = await failed(storage)
      const first = retry()
      const refused = workflows.change(() => service.setState(id, 'callback', () => {}))
      await expect(refused).rejects.toThrow()
      // It still runs, so there is nothing else to retry
      expect(await retry()).toMatchObject({ success: false, error: 'No failed operation to retry' })
      if (success) settle().resolve('0 0 1 */3 *')
      else settle().reject(new Error('still offline'))
      expect(await first).toMatchObject({ success })
      const errors = open(storage).service.getErrors(id)
      if (success) expect(errors).toMatchObject([{ resolved: true }])
      else {
        expect(errors).toHaveLength(2)
        expect(service.getMetrics(id).errorCount).toBe(2)
        setCronConverter(async () => '0 0 1 1 *')
        expect(await retry()).toEqual({ success: true })
      }
    })
  )
})

describe('a refused operation', () => {
  it('leaves the workflow as it was, also when it fails halfway through a restart', () =>
    inObject(async (storage) => {
      const { workflows, service } = open(storage)
      const { id } = await workflows.change(() =>
        service.createFromDefinition({
          name: 'broken',
          schedules: [{ type: 'cron', expression: 'never' }],
        })
      )
      await workflows.change(() => service.setState(id, 'total', 5))
      await workflows.change(() => service.emitWithDelay(id, 'Order.placed', 1, 60_000))
      const state = (from: WorkflowServiceCore) =>
        structuredClone([from.getState(id), from.getStatus(id), from.getPendingEvents(id)])
      const before = state(service)
      await expect(workflows.change(() => service.restart(id))).rejects.toThrow('cron')
      expect(state(service)).toEqual(before)
      expect(state(open(storage).service)).toEqual(before)
    }))

  it('does not leave an imported workflow behind', () =>
    inObject(async (storage) => {
      const { workflows, service } = open(storage)
      const { id } = await workflows.change(() => service.create('source'))
      const exported = await service.export(id)
      const load = (state: object) =>
        workflows.change(() =>
          service.import({ ...exported, state: { ...exported.state, ...state } })
        )
      for (const entry of [null, 1, 'event', [], {}, { type: 'event', timestamp: 1 }]) {
        await expect(load({ history: [entry] })).rejects.toThrow('history[0]')
      }
      await expect(load({ context: { text: LARGE + LARGE } })).rejects.toThrow('too large')
      expect(service.list()).toEqual([id])
      expect(open(storage).service.list()).toEqual([id])
    }))

  it('imports a history that is longer than the arguments a function can take', () =>
    inObject(async (storage) => {
      const { workflows, service } = open(storage)
      const exported = await service.export(service.create('source').id)
      const history = Array.from({ length: 200_000 }, (_, n) => ({
        type: 'event' as const,
        name: `Order.n${n}`,
        timestamp: n,
      }))
      const { id } = await workflows.change(() =>
        service.import({ ...exported, state: { ...exported.state, history } })
      )
      const stored = names(open(storage).service.getState(id).history)
      expect([stored.length, stored.at(-1)]).toEqual([MAX_HISTORY, 'Order.n199999'])
    }))

  it('does not keep a delay that no alarm can wait for', () =>
    inObject(async (storage, object) => {
      const call = async (name: string, ...args: unknown[]) =>
        accepted(await object.call(name as 'create', args)) as any
      const { id } = await call('create')
      const { id: other } = await call('create')
      const event = await call('emitWithDelay', other, 'Order.placed', 1, 60_000)
      const delay = Date.UTC(2200, 0) - Date.now()
      await expect(call('emitWithDelay', id, 'Order.placed', 1, delay)).rejects.toThrow('2189')
      expect(await call('getPendingEvents', id)).toEqual([])
      expect(await call('cancelScheduledEvent', other, event)).toBe(true)
      await open(storage).workflows.rearm()
      // A schedule with such an interval starts, but has no next run
      const { id: rare } = await call('createFromDefinition', {
        name: 'rare',
        schedules: [{ type: 'week', value: 100_000 }],
      })
      await call('start', rare)
      expect(await storage.getAlarm()).toBeNull()
    }))
})

describe('history', () => {
  it('keeps the latest entries, and starts again after a restart of the workflow', () =>
    inObject(async (storage) => {
      const { workflows, service } = open(storage)
      const { id } = await workflows.change(() => service.create())
      const emit = (from: number, to: number) =>
        workflows.change(() => {
          for (let n = from; n < to; n++) service.emit(id, `Order.n${n}`, null)
        })
      await emit(0, MAX_HISTORY - 1)
      await emit(MAX_HISTORY - 1, MAX_HISTORY + 2)
      const stored = names(open(storage).service.getState(id).history)
      expect(stored).toHaveLength(MAX_HISTORY)
      expect([stored[0], stored.at(-1)]).toEqual(['Order.n2', `Order.n${MAX_HISTORY + 1}`])
      expect(names(service.getState(id).history)).toEqual(stored)

      await workflows.change(() => service.restart(id))
      expect(names(open(storage).service.getState(id).history)).toEqual(['restarted'])
    }))
})

describe('memory', () => {
  it('keeps less history when its entries are large', () =>
    inObject(async (storage) => {
      const { workflows, service } = open(storage)
      const { id } = await workflows.change(() => service.create())
      for (let n = 0; n < 9; n++) {
        await workflows.change(() => service.emit(id, `Order.n${n}`, { [LARGE]: n }))
      }
      const kept = names(service.getState(id).history)
      expect(kept).toEqual(['Order.n4', 'Order.n5', 'Order.n6', 'Order.n7', 'Order.n8'])
      expect(names(open(storage).service.getState(id).history)).toEqual(kept)
      // A store that has loaded the workflow counts the same way
      const second = open(storage)
      await second.workflows.change(() => second.service.emit(id, 'Order.last', LARGE))
      expect(names(second.service.getState(id).history)).toEqual([...kept.slice(1), 'Order.last'])
      expect(names(open(storage).service.getState(id).history)).toHaveLength(5)
    }))

  it('is not filled by summaries or by destroying workflows', () =>
    inObject(async (storage) => {
      const first = open(storage)
      const ids: string[] = []
      for (const name of ['a', 'b', 'c']) {
        const { id } = await first.workflows.change(() => first.service.create(name))
        await first.workflows.change(() => first.service.emit(id, 'Order.placed', 1))
        ids.push(id)
      }
      await first.workflows.change(() => first.service.start(ids[1]!))

      const { workflows, service, reads } = watch(storage)
      expect(service.listByName('a')).toEqual([ids[0]])
      expect(service.listByStatus('running')).toEqual([ids[1]])
      expect(service.getAggregateMetrics()).toMatchObject({
        totalWorkflows: 3,
        runningWorkflows: 1,
        totalEventsEmitted: 3,
      })
      expect(reads.filter((key) => !key.startsWith('workflow:'))).toEqual([])
      reads.length = 0
      await workflows.change(() => service.destroy(ids[0]!))
      expect(service.list()).toEqual(ids.slice(1))
      await expect(service.destroy(ids[0]!)).rejects.toThrow('not found')
      await workflows.change(() => service.clear())
      expect(reads.filter((key) => key.startsWith('workflow:'))).toEqual([])
      expect([...storage.kv.list()]).toEqual([])
    }))

  it('releases workflows that were not used lately, except those with a listener', () =>
    inObject(async (storage) => {
      const { workflows, service, reads } = watch(storage)
      const ids: string[] = []
      const heard: string[] = []
      for (let n = 0; n < 6; n++) {
        const { id } = await workflows.change(() => service.create())
        ids.push(id)
        if (n === 0) service.subscribeToEvents(id, (name) => void heard.push(name))
        for (let i = 0; i < 5; i++)
          await workflows.change(() => service.emit(id, `Order.n${i}`, LARGE))
      }
      reads.length = 0
      const loads = (id: string) => {
        service.getState(id)
        return reads.splice(0).some((key) => key.startsWith('history:'))
      }
      expect([ids[0]!, ids[5]!, ids[1]!, ids[1]!].map(loads)).toEqual([false, false, true, false])

      // A released workflow is written as well as any other
      await workflows.change(() => service.emitToAll('Order.all', 1))
      expect(heard.at(-1)).toBe('Order.all')
      const { service: later } = open(storage)
      for (const id of ids) {
        expect(names(later.getState(id).history).slice(-2)).toEqual(['Order.n4', 'Order.all'])
      }
    }))
})

describe('a scope with a lot of history', () => {
  /** Workflows of about 9.5 MB each */
  const fill = async (storage: DurableObjectStorage, count = 5) => {
    const { workflows, service } = open(storage)
    const ids: string[] = []
    for (let n = 0; n < count; n++) {
      const { id } = await workflows.change(() => service.create(`large-${n}`))
      ids.push(id)
      for (let i = 0; i < 5; i++)
        await workflows.change(() => service.emit(id, `Order.n${i}`, LARGE))
    }
    return ids
  }

  it('gets an event one workflow at a time', () =>
    inObject(async (storage) => {
      const ids = await fill(storage)
      const { workflows, service, reads, writes } = watch(storage)
      const heard: string[] = []
      service.subscribeToEvents(ids[0]!, (name) => void heard.push(name))
      reads.length = 0
      const { eventIds } = await workflows.change(() => service.emitToAll('Order.all', 1))
      expect(new Set(eventIds).size).toBe(5)
      const written = writes.find(([key]) => key === `workflow:${ids[0]}`)![1]
      expect(written).toBeLessThan(reads.indexOf(`history:${ids[1]}:`))
      expect(heard).toEqual(['Order.all'])
      for (const id of ids)
        expect(names(open(storage).service.getState(id).history).at(-1)).toBe('Order.all')
    }))

  it('gets it nowhere if one workflow cannot store it', () =>
    inObject(async (storage) => {
      const ids = await fill(storage)
      const { workflows, service, full } = watch(storage)
      const heard: string[] = []
      service.subscribeToEvents(ids[0]!, (name) => void heard.push(name))
      full.add(`workflow:${ids[4]}`)
      await expect(workflows.change(() => service.emitToAll('Order.all', 1))).rejects.toThrow(
        'no room'
      )
      expect(heard).toEqual([])
      for (const from of [service, open(storage).service])
        for (const id of ids) {
          expect(names(from.getState(id).history).at(-1)).toBe('Order.n4')
          expect(from.getMetrics(id).eventsEmitted).toBe(5)
        }
      // The next change is stored as usual
      full.clear()
      await workflows.change(() => service.emitToAll('Order.next', 1))
      expect(names(open(storage).service.getState(ids[0]!).history).at(-1)).toBe('Order.next')
    }))

  it('is searched a part at a time', () =>
    inObject(async (storage) => {
      const ids = await fill(storage)
      const { service } = open(storage)
      let [now, most] = [0, 0]
      const found = await service.find(async ({ name }) => {
        most = Math.max(most, ++now)
        await new Promise((resolve) => setTimeout(resolve, 5))
        now--
        return name === 'large-1' || name === 'large-3'
      })
      expect(found.map(({ id }) => id)).toEqual([ids[1], ids[3]])
      expect(most).toBe(1)
      expect(service.find(({ name }) => name === 'large-4').map(({ id }) => id)).toEqual([ids[4]])
    }))

  it('is listed by page', () =>
    inObject(async (storage) => {
      const ids = await fill(storage, 3)
      const { service, reads } = watch(storage)
      expect(service.getAll({ limit: 1, offset: 1 }).map(({ id }) => id)).toEqual([ids[1]])
      expect(reads.filter((key) => key.startsWith('history:'))).toEqual([`history:${ids[1]}:`])
      expect(service.getAll({ offset: 2 }).map(({ id }) => id)).toEqual([ids[2]])
      expect(service.getAll({ limit: 5, offset: 3 })).toEqual([])
      expect(service.getAll()).toHaveLength(3)
    }))
})

describe('due events', () => {
  const setup = async (storage: DurableObjectStorage) => {
    const { workflows, service } = open(storage)
    const { id } = await workflows.change(() => service.create())
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() - 60_000)
    for (const name of ['Order.b', 'Order.a', 'Order.c']) {
      await workflows.change(() => service.emitWithDelay(id, name, LARGE, 1000))
    }
    vi.restoreAllMocks()
    return id
  }

  it('are sent in order, also when they are as large as a value can be', () =>
    inObject(async (storage) => {
      const id = await setup(storage)
      const { workflows, service } = open(storage)
      // As when the alarm goes off
      await storage.deleteAlarm()
      await workflows.runDue()
      expect(names(service.getState(id).history)).toEqual(['Order.b', 'Order.a', 'Order.c'])
      expect(open(storage).service.getPendingEvents(id)).toEqual([])
      expect(await storage.getAlarm()).toBeNull()
    }))

  it('are sent once when the object stops halfway, and listeners hear of them once', () =>
    inObject(async (storage) => {
      const id = await setup(storage)
      const { workflows, service } = open(storage)
      const heard: string[] = []
      service.subscribeToEvents(id, (name) => void heard.push(name))
      vi.spyOn(storage, 'transactionSync').mockImplementationOnce(() => {
        throw new Error('stopped')
      })
      await workflows.runDue()
      expect(heard).toEqual([])
      expect(open(storage).service.getPendingEvents(id)).toHaveLength(3)
      expect(await storage.getAlarm()).toBeGreaterThan(Date.now())

      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000)
      await workflows.runDue()
      expect(heard).toEqual(['Order.b', 'Order.a', 'Order.c'])
      expect(names(open(storage).service.getState(id).history)).toEqual(heard)
    }))

  it('are sent even if those of another workflow cannot be stored', () =>
    inObject(async (storage) => {
      const { workflows, service } = open(storage)
      const ids = [0, 1, 2].map(() => crypto.randomUUID())
      for (const n of ids.keys()) {
        ids[n] = (await workflows.change(() => service.create())).id
        await workflows.change(() => service.emitWithDelay(ids[n]!, 'Order.placed', 1, n))
      }
      // The largest state that fits. Sending the event adds a date, for which there is no room.
      let [fits, fails] = [0, 3_000_000]
      while (fails - fits > 1) {
        const size = Math.floor((fits + fails) / 2)
        const attempt = workflows.change(() => service.setState(ids[0]!, 'text', 'x'.repeat(size)))
        await attempt.then(
          () => (fits = size),
          () => (fails = size)
        )
      }
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      await workflows.runDue()
      const sent = ids.map((id) => names(open(storage).service.getState(id).history))
      expect(sent).toEqual([[], ['Order.placed'], ['Order.placed']])
      expect(log.mock.calls.map(([message]) => message)).toEqual([expect.stringContaining(ids[0]!)])
      expect(await storage.getAlarm()).toBeGreaterThan(Date.now() + 1000)
    }))

  it('do not wait for a schedule that is still being converted', () =>
    inObject(async (storage) => {
      let answer = (_: string) => {}
      setCronConverter(() => new Promise((resolve) => (answer = resolve)))
      const { workflows, service } = open(storage)
      const { id: slow } = await workflows.change(() =>
        service.createFromDefinition({
          name: 'slow',
          schedules: [{ type: 'natural', description: 'at the end of the quarter' }],
        })
      )
      await workflows.change(() => service.start(slow))
      const { id } = await workflows.change(() => service.create())
      await workflows.change(() => service.emitWithDelay(id, 'Order.placed', 1, 0))
      const run = workflows.runDue()
      await vi.waitFor(
        () => expect(names(open(storage).service.getState(id).history)).toEqual(['Order.placed']),
        10_000
      )
      answer('0 0 1 */3 *')
      await run
      expect(await storage.getAlarm()).toBeGreaterThan(Date.now() + 1000)
    }))

  it('wait for the next attempt also if a schedule still has to be converted', () =>
    inObject(async (storage) => {
      setCronConverter(async () => '0 0 1 */3 *')
      const { workflows, service } = open(storage)
      const { id } = await workflows.change(() =>
        service.createFromDefinition({
          name: 'report',
          schedules: [{ type: 'natural', description: 'at the end of the quarter' }],
        })
      )
      await workflows.change(() => service.start(id))
      await workflows.change(() => service.emitWithDelay(id, 'Order.placed', 1, 0))
      vi.spyOn(console, 'error').mockImplementation(() => {})
      vi.spyOn(storage, 'transactionSync').mockImplementationOnce(() => {
        throw new Error('stopped')
      })
      await workflows.runDue()
      expect(await storage.getAlarm()).toBeGreaterThan(Date.now() + 1000)
    }))

  it('are held while paused and dropped by stop, destroy and clear', () =>
    inObject(async (storage) => {
      const { workflows, service } = open(storage)
      const start = async () => {
        const { id } = await workflows.change(() => service.create())
        await workflows.change(() => service.start(id))
        await workflows.change(() => service.emitWithDelay(id, 'Order.placed', 1, 60_000))
        expect(await storage.getAlarm()).not.toBeNull()
        return id
      }
      const paused = await start()
      await workflows.change(() => service.pause(paused))
      expect(await storage.getAlarm()).toBeNull()
      await workflows.change(() => service.resume(paused))
      expect(await storage.getAlarm()).not.toBeNull()
      await workflows.change(() => service.stop(paused))
      expect(await storage.getAlarm()).toBeNull()
      const destroyed = await start()
      await workflows.change(() => service.destroy(destroyed))
      expect(await storage.getAlarm()).toBeNull()
      await start()
      await workflows.change(() => service.clear())
      expect(await storage.getAlarm()).toBeNull()
      expect([...storage.kv.list()]).toEqual([])
    }))

  // workerd ignores an alarm for the time that just went off
  it('get a later alarm when theirs goes off early', () =>
    inObject(async (storage) => {
      const { workflows, service } = open(storage)
      const { id } = await workflows.change(() => service.create())
      await workflows.change(() => service.emitWithDelay(id, 'Order.placed', 1, 60_000))
      const early = async (store: WorkflowStore) => {
        const wentOff = await storage.getAlarm()
        await storage.deleteAlarm()
        await store.runDue()
        expect(await storage.getAlarm()).toBeGreaterThan(wentOff!)
      }
      // In a new instance, then twice in an instance that set the alarm itself
      await early(open(storage).workflows)
      const restarted = open(storage).workflows
      await restarted.rearm()
      await early(restarted)
      await early(restarted)
      // In a new instance after one that set the alarm again
      await open(storage).workflows.rearm()
      await early(open(storage).workflows)
      expect(service.getEventHistory(id)).toEqual([])
    }))

  for (const restarts of [false, true])
    for (const behind of [1, 2, 1_200])
      it(`need few alarms with a clock ${behind} ms behind${
        restarts ? ', also with a restart before each' : ''
      }`, () =>
        inObject(async (storage) => {
          const { workflows, service } = open(storage)
          const { id } = await workflows.change(() => service.create())
          await workflows.change(() => service.emitWithDelay(id, 'Order.placed', 1, 60_000))
          const clock = vi.spyOn(Date, 'now')
          let store = workflows
          let alarms = 0
          for (let alarm = await storage.getAlarm(); alarm !== null; alarms++) {
            // Without `rearm()`, as an alarm wakes an object without calling it
            if (restarts) store = open(storage).workflows
            clock.mockReturnValue(alarm - behind)
            await storage.deleteAlarm()
            await store.runDue()
            const next = await storage.getAlarm()
            // workerd would ignore it
            expect(next).not.toBe(alarm)
            expect(alarms).toBeLessThan(3)
            alarm = next
          }
          expect(names(open(storage).service.getEventHistory(id) as never)).toHaveLength(1)
        }))

  it('are sent by the alarm of the object', async () => {
    const owner = owners.get(owners.idFromName('storage-alarm'))
    const { id } = accepted(await owner.call('create', [])) as { id: string }
    accepted(await owner.call('emitWithDelay', [id, 'Order.placed', 1, 30]))
    await new Promise((resolve) => setTimeout(resolve, 100))
    await runDurableObjectAlarm(owner)
    // The alarm can also have gone off by itself, and then it may still be at work
    await vi.waitFor(
      async () => {
        const history = accepted(await owner.call('getEventHistory', [id]))
        expect(history).toMatchObject([{ event: 'Order.placed', data: 1 }])
      },
      { timeout: 20_000, interval: 50 }
    )
  })
})
