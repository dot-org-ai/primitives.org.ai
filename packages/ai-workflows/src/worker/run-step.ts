/** How the wrappers of this package call `step.do()` */

import { parseDuration } from '../durable-duration.js'
import type { StepConfig, WorkflowStep } from './durable-step.js'

/** What Workflows documents for a step that sets no delay */
const DEFAULT_DELAY = 10_000

/** The text that Workflows documents for a duration. It counts '5 s' as 5 milliseconds. */
const NATIVE_DURATION = /^\d+(\.\d+)? (second|minute|hour|day|week|month|year)s?$/

/** Workflows does not understand short forms such as '500ms': an instance that sleeps so can stop */
export function nativeDuration(duration: string | number): string | number {
  if (typeof duration === 'number' || NATIVE_DURATION.test(duration)) return duration
  try {
    return parseDuration(duration, 'cloudflare')
  } catch {
    return duration
  }
}

/** Workflows replaces a timeout of 0, but not of '0 seconds', by its default of 24 hours */
export function nativeTimeout(timeout: string | number): string | number {
  const duration = nativeDuration(timeout)
  return duration === 0 ? '0 seconds' : duration
}

/**
 * The settings in a form that every version of Workflows accepts. Some do not run a step that has
 * `retries` without a delay, or a short duration such as '500ms'. Others fail on a delay of 0.
 */
export function nativeConfig<Config extends StepConfig>(
  config: Config,
  defaultDelay: number = DEFAULT_DELAY
) {
  const { retries, timeout } = config
  const delay = nativeDuration(retries?.delay ?? defaultDelay)
  return {
    ...config,
    ...(timeout !== undefined && { timeout: nativeDuration(timeout) }),
    ...(retries && { retries: { ...retries, delay: Number(delay) === 0 ? '0 seconds' : delay } }),
  }
}

/** Steps that run in this process, without Workflows. They retry only if they are told to. */
export const localSteps = new WeakSet<WorkflowStep>()

/** `workflowStep.do()` with settings that Workflows accepts */
export function runStep<T>(
  workflowStep: WorkflowStep,
  name: string,
  config: StepConfig | undefined,
  callback: (context?: { attempt?: number }) => Promise<T>
): Promise<T> {
  if (!config) return workflowStep.do(name, callback)
  return workflowStep.do(
    name,
    localSteps.has(workflowStep) ? config : nativeConfig(config),
    callback
  )
}
