/**
 * Step scheduling shared by TopologicalExecutor and BuiltWorkflow.execute()
 *
 * Levels run in order and the steps of a level run in parallel, within an optional
 * concurrency limit. A dependency timeout is the one exception to level order: once
 * a dependent stops waiting for a step, that step no longer holds back later levels.
 */

import { parseDuration } from '../durable-duration.js'
import type { ExecutionLevel } from '../graph/topological-sort.js'
import { setLocalTimeout } from '../local-timer.js'

/**
 * Thrown when a step's hard dependency is still running after the dependency's timeout
 */
export class DependencyTimeoutError extends Error {
  /** The step that stopped waiting. It never ran. */
  readonly step: string
  /** The dependency that was still running */
  readonly dependency: string
  /** Milliseconds */
  readonly timeout: number

  constructor(step: string, dependency: string, timeout: number) {
    super(`Step "${step}" timed out after ${timeout}ms waiting for dependency "${dependency}"`)
    this.name = 'DependencyTimeoutError'
    this.step = step
    this.dependency = dependency
    this.timeout = timeout
  }
}

/** How a dependent stopped waiting */
export type WaitOutcome = 'settled' | 'timed-out'

export interface ScheduledDependency {
  id: string
  /** A soft dependent runs without the result after a timeout. A hard one fails. */
  soft: boolean
  timeout?: string | number | undefined
}

export interface ScheduleOptions {
  levels: ExecutionLevel[]
  dependencies: (stepId: string) => ScheduledDependency[]
  maxConcurrency?: number | undefined
  /** Whether the step already has a result, so it neither waits nor runs */
  isDone?: (stepId: string) => boolean
  /** Whether to run a step whose dependencies have settled */
  shouldRun?: (stepId: string) => boolean
  /** Run a step. A rejection stops the schedule. */
  run: (stepId: string, level: number) => Promise<void>
  /** Handle a hard dependency timeout. Throwing stops the schedule. */
  onDependencyTimeout: (error: DependencyTimeoutError, level: number) => void
  /** Perform a wait, storing its outcome if the run can be replayed */
  recordWait?: (
    name: string,
    timeout: number,
    wait: () => Promise<WaitOutcome>
  ) => Promise<WaitOutcome>
  onLevelStart?: (level: ExecutionLevel) => void
  onLevelComplete?: (level: ExecutionLevel) => void
}

interface Signal<T> {
  promise: Promise<T>
  resolve: (value: T) => void
}

function signal<T = void>(): Signal<T> {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

/** Throw unless the limit is a positive integer, Infinity or undefined */
export function assertMaxConcurrency(limit: number | undefined): void {
  if (limit !== undefined && limit !== Infinity && !(Number.isInteger(limit) && limit > 0)) {
    throw new RangeError(`maxConcurrency must be a positive integer, received ${limit}`)
  }
}

/** First-come, first-served slots */
function createSlots(limit = Infinity) {
  const queue: Array<() => void> = []
  let used = 0
  return {
    async acquire(): Promise<void> {
      if (used < limit) used++
      else await new Promise<void>((resolve) => queue.push(resolve))
    },
    /** Hands the slot to the next in line, if any */
    release(): void {
      const next = queue.shift()
      if (next) next()
      else used--
    },
  }
}

/** A dependent's timed wait for one dependency */
interface TimedWait {
  dependent: string
  dependency: string
  timeout: number
  outcome: Signal<WaitOutcome>
}

/**
 * Run every step in dependency order
 *
 * Resolves once all steps have settled, including those that dependents stopped
 * waiting for. Rejects on the first failure. Steps already running then continue,
 * but no more are started and all dependency timers are cleared.
 */
export async function runSchedule(options: ScheduleOptions): Promise<void> {
  const { levels, isDone, shouldRun, onDependencyTimeout } = options
  const recordWait: NonNullable<ScheduleOptions['recordWait']> =
    options.recordWait ?? ((_name, _timeout, wait) => wait())
  const slots = createSlots(options.maxConcurrency)

  const settled = new Map<string, Signal<void>>()
  /** Resolves when a step settles or a dependent stops waiting for it */
  const released = new Map<string, Signal<void>>()
  const waits = new Map<string, TimedWait[]>()
  const pendingTimers = new Set<() => void>()
  let stopped = false

  for (const { nodes } of levels) {
    for (const stepId of nodes) {
      settled.set(stepId, signal())
      released.set(stepId, signal())
      waits.set(stepId, [])
    }
  }

  // Resolve every duration before any step runs, so an invalid one has no side effects
  const conditions = new Map<string, Array<() => Promise<void>>>()
  for (const { nodes } of levels) {
    for (const stepId of nodes) {
      conditions.set(
        stepId,
        options.dependencies(stepId).map(({ id, soft, timeout }) => {
          if (timeout === undefined) return () => settled.get(id)!.promise
          const wait: TimedWait = {
            dependent: stepId,
            dependency: id,
            timeout: parseDuration(timeout),
            outcome: signal(),
          }
          waits.get(id)!.push(wait)
          return async () => {
            if ((await wait.outcome.promise) === 'timed-out' && !soft) {
              throw new DependencyTimeoutError(stepId, id, wait.timeout)
            }
          }
        })
      )
    }
  }

  const stop = () => {
    stopped = true
    for (const cancel of pendingTimers) cancel()
  }

  const untilSettled = (stepId: string, timeout: number): Promise<WaitOutcome> =>
    new Promise((resolve) => {
      const finish = (outcome: WaitOutcome) => {
        cancelTimer()
        pendingTimers.delete(cancel)
        resolve(outcome)
      }
      const cancel = () => finish('settled')
      const cancelTimer = setLocalTimeout(() => finish('timed-out'), timeout)
      pendingTimers.add(cancel)
      void settled.get(stepId)!.promise.then(cancel)
    })

  /** Start the timed waits on a step that is about to run */
  const startWaits = (stepId: string): Promise<unknown> =>
    Promise.all(
      waits.get(stepId)!.map(async ({ dependent, dependency, timeout, outcome }) => {
        const result = await recordWait(`${dependent}:wait-for:${dependency}`, timeout, () =>
          untilSettled(dependency, timeout)
        )
        outcome.resolve(result)
        if (result === 'timed-out') released.get(dependency)!.resolve()
      })
    )

  let previousLevels = Promise.resolve()

  const tasks = levels.flatMap((level) => {
    const ready = previousLevels
    let remaining = level.nodes.length
    let started = false

    const startLevel = () => {
      if (started) return
      started = true
      options.onLevelStart?.(level)
    }
    const settle = (stepId: string) => {
      startLevel()
      if (--remaining === 0) options.onLevelComplete?.(level)
      settled.get(stepId)!.resolve()
      released.get(stepId)!.resolve()
    }

    const runStep = async (stepId: string): Promise<void> => {
      if (isDone?.(stepId)) {
        await ready
      } else {
        let timeout: DependencyTimeoutError | undefined
        try {
          await Promise.all([ready, ...conditions.get(stepId)!.map((condition) => condition())])
        } catch (error) {
          if (!(error instanceof DependencyTimeoutError)) throw error
          timeout = error
        }
        if (stopped) return
        startLevel()

        if (timeout) {
          onDependencyTimeout(timeout, level.level)
        } else if (shouldRun?.(stepId) ?? true) {
          let waiting: Promise<unknown>
          await slots.acquire()
          try {
            if (stopped) return
            waiting = startWaits(stepId)
            await Promise.race([
              options.run(stepId, level.level),
              // Only a wait that could not be recorded interrupts the step
              waiting.then(() => new Promise<never>(() => {})),
            ])
            settle(stepId)
          } finally {
            slots.release()
          }
          await waiting
          return
        }
      }
      if (stopped) return
      // Nothing ran, so there was nothing to time
      for (const { outcome } of waits.get(stepId)!) outcome.resolve('settled')
      settle(stepId)
    }

    previousLevels = Promise.all([
      previousLevels,
      ...level.nodes.map((stepId) => released.get(stepId)!.promise),
    ]).then(() => {})

    return level.nodes.map((stepId) =>
      runStep(stepId).catch((error) => {
        stop()
        throw error
      })
    )
  })

  await Promise.all(tasks)
}
