/** A schedule that cannot be converted would never run, so the caller must hear about it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The converter is module state that cannot be unset, so load fresh modules for each test.
async function load() {
  vi.resetModules()
  const [{ Workflow }, { setCronConverter }, { WorkflowServiceCore }, { WorkflowBuilder }] =
    await Promise.all([
      import('../src/workflow.js'),
      import('../src/every.js'),
      import('../src/worker.js'),
      import('../src/worker/workflow-builder.js'),
    ])
  const service = new WorkflowServiceCore()
  const register = (handler = async () => {}) =>
    service.registerWorkflow(
      WorkflowBuilder.create('report').every('first Monday of the month').do(handler).build()
    )
  return { Workflow, setCronConverter, service, register }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('without a converter', () => {
  it('registerWorkflow() refuses the schedule', async () => {
    const { service, register } = await load()
    expect(() => register()).toThrow(/"first Monday of the month".*setCronConverter/)
    expect(service.list()).toEqual([])
  })

  it('start() refuses the schedule and starts nothing', async () => {
    const { Workflow } = await load()
    const workflow = Workflow(($) => {
      $.every.seconds(1)(() => {})
      $.every('payday', () => {})
    })
    await expect(workflow.start()).rejects.toThrow(/"payday".*setCronConverter/)
    expect(workflow.timerCount).toBe(0)
  })
})

describe.each([
  ['fails', async () => Promise.reject(new Error('model offline')), /payday.*model offline/],
  ['returns no cron expression', async () => 'on payday', /payday.*Invalid cron expression/],
  [
    'throws',
    () => {
      throw new Error('bad key')
    },
    /payday.*bad key/,
  ],
] as const)('when the converter %s', (_name, converter, message) => {
  it('schedulesReady() rejects', async () => {
    const { Workflow, setCronConverter } = await load()
    setCronConverter(converter)
    const workflow = Workflow(($) => $.every('payday', () => {}))
    await workflow.start()
    await expect(workflow.schedulesReady()).rejects.toThrow(message)
    await workflow.stop()
  })
})

it('schedulesReady() resolves once the schedules run, and after a stop', async () => {
  const { Workflow, setCronConverter } = await load()
  setCronConverter(async () => '0 * * * *')
  const workflow = Workflow(($) => $.every('payday', () => {}))
  await workflow.schedulesReady()
  await workflow.start()
  await workflow.schedulesReady()
  expect(workflow.timerCount).toBe(1)
  await workflow.stop()

  setCronConverter(() => Promise.reject(new Error('late')))
  await workflow.start()
  await workflow.stop()
  await workflow.schedulesReady()
})

it('the service records a failed conversion, and retry() converts again', async () => {
  const { setCronConverter, service, register } = await load()
  setCronConverter(() => Promise.reject(new Error('model offline')))
  const handler = vi.fn(async () => {})
  const { id } = register(handler)
  const onError = vi.fn()
  service.setErrorHandler(id, onError)
  await service.start(id)
  await vi.advanceTimersByTimeAsync(0)

  expect(service.getErrors(id)).toMatchObject([
    { schedule: 'first Monday of the month', message: expect.stringContaining('model offline') },
  ])
  expect(onError).toHaveBeenCalledOnce()

  expect(await service.retry(id)).toMatchObject({ success: false })
  setCronConverter(async () => '* * * * *')
  expect(await service.retry(id)).toEqual({ success: true })
  await vi.advanceTimersByTimeAsync(60_000)
  expect(handler).toHaveBeenCalledOnce()
  service.clear()
})
