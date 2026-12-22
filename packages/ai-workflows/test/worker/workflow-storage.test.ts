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
      await expect(call('setState', large.id, 'b', LARGE)).rejects.toThrow()
      await expect(call('emitToAll', 'Order.placed', LARGE + LARGE)).rejects.toThrow()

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
      await vi.waitFor(() =>
        expect(names(open(storage).service.getState(id).history)).toEqual(['Order.placed'])
      )
      answer('0 0 1 */3 *')
      await run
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

  it('are sent by the alarm of the object', async () => {
    const owner = owners.get(owners.idFromName('storage-alarm'))
    const { id } = accepted(await owner.call('create', [])) as { id: string }
    accepted(await owner.call('emitWithDelay', [id, 'Order.placed', 1, 30]))
    await new Promise((resolve) => setTimeout(resolve, 100))
    await runDurableObjectAlarm(owner)
    const history = accepted(await owner.call('getEventHistory', [id]))
    expect(history).toMatchObject([{ event: 'Order.placed', data: 1 }])
  })
})
