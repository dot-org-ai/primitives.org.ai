import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  createInProcessDurableExecution,
  DurableStepError,
  type InProcessWorkflowContext,
} from '../src/durable-execution.js'
import { getActiveCronJobs } from '../src/cron-scheduler.js'
import { createMemoryDatabaseContext } from '../src/database-context.js'
import { MAX_TIMEOUT_MS } from '../src/local-timer.js'
import { getLogger } from '../src/logger.js'
import { createWorkflowRuntime } from '../src/runtime.js'
import type { DatabaseContext } from '../src/types.js'

describe('createInProcessDurableExecution', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('omits the runtime from the adapter and run context by default', async () => {
    const dx = createInProcessDurableExecution()
    const ctx = await dx.run('capture', async (ctx) => ctx, undefined)
    expect(dx.runtime).toBeUndefined()
    expect(ctx.runtime).toBeUndefined()
  })

  it('exposes the supplied runtime on the adapter and run context', async () => {
    const runtime = createWorkflowRuntime()
    const dx = createInProcessDurableExecution({ runtime })
    const ctx = await dx.run('capture', async (ctx) => ctx, undefined)
    expect(dx.runtime).toBe(runtime)
    expect(ctx.runtime).toBe(runtime)
  })

  it('follows cron boundaries without a runtime and stops on unsubscribe', async () => {
    vi.useFakeTimers({ now: new Date('2025-01-01T10:00:30') })
    const dx = createInProcessDurableExecution()
    const task = vi.fn(async (_ctx: InProcessWorkflowContext<undefined>) => {})
    const sub = dx.schedule('sync', '*/2 * * * *', task)

    await vi.advanceTimersByTimeAsync(89_999)
    expect(task).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(task).toHaveBeenCalledTimes(1)
    expect(task.mock.calls[0]![0].runtime).toBeUndefined()
    expect(task.mock.calls[0]![0].input).toBeUndefined()

    sub.unsubscribe()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(task).toHaveBeenCalledTimes(1)
  })

  it('rejects a zero cron step when registering a schedule', () => {
    const dx = createInProcessDurableExecution()
    expect(() => dx.schedule('sync', '*/0 * * * *', async () => {})).toThrow(/cron step/i)
  })

  it('waits for the first of the month even when the delay exceeds the timer limit', async () => {
    vi.useFakeTimers({ now: new Date('2025-01-01T00:00:00') })
    const dx = createInProcessDurableExecution()
    const task = vi.fn(async () => {})
    const sub = dx.schedule('monthly', '0 0 1 * *', task)

    // Catch a timer overflow before advancing through a month of 1 ms ticks.
    await vi.advanceTimersByTimeAsync(1)
    expect(task).not.toHaveBeenCalled()
    const untilFebruary = new Date('2025-02-01T00:00:00').getTime() - Date.now()
    await vi.advanceTimersByTimeAsync(untilFebruary - 1)
    expect(task).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(task).toHaveBeenCalledTimes(1)
    sub.unsubscribe()
  })

  it('keeps the February deadline across timer chunks and cancels the current timer', async () => {
    vi.useFakeTimers({ now: new Date('2025-01-06T00:00:00') })
    const task = vi.fn(async () => {})
    const sub = createInProcessDurableExecution().schedule('annual', '0 0 1 2 *', task)
    try {
      const job = getActiveCronJobs().find((job) => job.id === sub.id)!
      const deadline = job.nextRun!
      expect(deadline).toEqual(new Date('2025-02-01T00:00:00'))
      expect(job.timer?.hasRef()).toBe(false)

      await vi.advanceTimersByTimeAsync(MAX_TIMEOUT_MS)
      expect(job.nextRun).toBe(deadline)
      expect(job.timer?.hasRef()).toBe(false)
      await vi.advanceTimersByTimeAsync(deadline.getTime() - Date.now() - 1)
      expect(task).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(task).toHaveBeenCalledOnce()
      expect(job.nextRun).toEqual(new Date('2026-02-01T00:00:00'))
      await vi.advanceTimersByTimeAsync(MAX_TIMEOUT_MS)
    } finally {
      sub.unsubscribe()
    }
    expect(vi.getTimerCount()).toBe(0)
  })

  it('runs scheduled work with the runtime and records failed and successful ticks', async () => {
    vi.useFakeTimers({ now: new Date('2025-01-01T10:00:00') })
    const log = vi.spyOn(getLogger(), 'error').mockImplementation(() => {})
    const runtime = createWorkflowRuntime()
    const dx = createInProcessDurableExecution({ runtime })
    const failure = new Error('offline')
    const task = vi
      .fn(async (_ctx: InProcessWorkflowContext<undefined>) => 'ok')
      .mockRejectedValueOnce(failure)
    const sub = dx.schedule('sync', '* * * * *', task)
    await vi.advanceTimersByTimeAsync(120_000)
    sub.unsubscribe()

    expect(task).toHaveBeenCalledTimes(2)
    expect(task.mock.calls[0]?.[0].runtime).toBe(runtime)
    expect(task.mock.calls[1]?.[0].runtime).toBe(runtime)
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Scheduled run "sync"'), failure)
    expect(runtime.state.history).toMatchObject([
      { name: 'durable-run:start:sync' },
      { name: 'durable-run:error:sync', data: { error: 'offline' } },
      { name: 'durable-run:start:sync' },
      { name: 'durable-run:finish:sync', data: { result: 'ok' } },
    ])
  })

  it('records run start/finish in runtime history', async () => {
    const runtime = createWorkflowRuntime()
    const dx = createInProcessDurableExecution({ runtime })
    await dx.run('hello', async () => 'ok', undefined)
    const names = runtime.state.history.map((entry) => entry.name)
    expect(names).toContain('durable-run:start:hello')
    expect(names).toContain('durable-run:finish:hello')
  })

  it('records run errors in runtime history when the body throws', async () => {
    const runtime = createWorkflowRuntime()
    const dx = createInProcessDurableExecution({ runtime })
    await expect(
      dx.run(
        'fail',
        async () => {
          throw new Error('nope')
        },
        undefined
      )
    ).rejects.toThrow('nope')
    const names = runtime.state.history.map((entry) => entry.name)
    expect(names).toContain('durable-run:start:fail')
    expect(names).toContain('durable-run:error:fail')
  })

  it('records cascade steps for each durable step', async () => {
    const runtime = createWorkflowRuntime()
    const dx = createInProcessDurableExecution({ runtime })
    await dx.run(
      'cascade',
      async (ctx) => {
        await ctx.step('step-a', async () => 'a')
        await ctx.step('step-b', async () => 'b')
      },
      undefined
    )
    const stepNames = runtime.cascade.steps.map((s) => s.name)
    expect(stepNames).toEqual(['step-a', 'step-b'])
    expect(runtime.cascade.steps.every((s) => s.status === 'completed')).toBe(true)
  })

  it('marks cascade step as failed when step throws', async () => {
    const runtime = createWorkflowRuntime()
    const dx = createInProcessDurableExecution({ runtime })
    const log = vi.spyOn(getLogger(), 'error').mockImplementation(() => {})
    await expect(
      dx.run(
        'fail-step',
        async (ctx) =>
          ctx.step('boom', async () => {
            throw new Error('kaboom')
          }),
        undefined
      )
    ).rejects.toBeInstanceOf(DurableStepError)
    expect(runtime.cascade.steps).toMatchObject([
      { status: 'failed', error: expect.any(DurableStepError) },
    ])
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('Step "boom" failed'),
      expect.any(DurableStepError)
    )
  })

  it('completes a shared step once by name for legacy databases returning void', async () => {
    const db: DatabaseContext = {
      ...createMemoryDatabaseContext(),
      createAction: vi.fn(async () => {}),
      completeAction: vi.fn(async () => {}),
    }
    const runtime = createWorkflowRuntime({ db })
    const dx = createInProcessDurableExecution({ runtime })

    await dx.run(
      'with-db',
      async (ctx) => {
        await Promise.all([
          ctx.step('write', async () => 'ok'),
          ctx.step('write', async () => 'unexpected duplicate'),
        ])
      },
      undefined
    )

    expect(db.createAction).toHaveBeenCalledTimes(1)
    expect(db.createAction).toHaveBeenCalledWith({
      actor: 'workflow',
      object: 'write',
      action: 'step',
      status: 'active',
    })
    expect(db.completeAction).toHaveBeenCalledTimes(1)
    expect(db.completeAction).toHaveBeenCalledWith('write', 'ok')
  })

  it.each(['createAction', 'completeAction'] as const)(
    'logs a failed %s without losing the step result',
    async (method) => {
      const db = createMemoryDatabaseContext()
      const runtime = createWorkflowRuntime({ db })
      const dx = createInProcessDurableExecution({ runtime })
      const log = vi.spyOn(getLogger(), 'error').mockImplementation(() => {})
      const failure = new Error('db down')
      vi.spyOn(db, method).mockRejectedValue(failure)

      await expect(dx.step('write', async () => 'ok')).resolves.toBe('ok')
      expect(log).toHaveBeenCalledTimes(1)
      expect(log).toHaveBeenCalledWith(expect.stringContaining('write'), failure)
    }
  )

  it('integrates with $.send: durable workflow can dispatch to runtime handlers', async () => {
    const runtime = createWorkflowRuntime()
    const handler = vi.fn()
    runtime.register('Plan', 'generated', handler)
    const dx = createInProcessDurableExecution({ runtime })

    await dx.run(
      'cascade',
      async (ctx) => {
        const plan = await ctx.step('plan', async () => ({ id: 'p-1' }))
        ctx.runtime!.$.send('Plan.generated', plan)
      },
      undefined
    )

    // Wait a tick for the async send to deliver.
    await Promise.resolve()
    await Promise.resolve()
    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ id: 'p-1' }), runtime.$)
  })

  it('top-level step (outside a run) also records a cascade step', async () => {
    const runtime = createWorkflowRuntime()
    const dx = createInProcessDurableExecution({ runtime })
    await dx.step('one-off', async () => 'done')
    expect(runtime.cascade.steps).toHaveLength(1)
    expect(runtime.cascade.steps[0]!.name).toBe('one-off')
    expect(runtime.cascade.steps[0]!.status).toBe('completed')
  })
})
