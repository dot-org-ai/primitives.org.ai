/**
 * Time limits in milliseconds. In every timeout option, `Infinity`, 0 and leaving it out mean:
 *
 * - `Infinity`: no limit.
 * - 0: no limit too, except where a caller may compute the time that is left until a person must
 *   answer. `submitRequest()` refuses 0, and `approve.withDeadline()` takes the date itself.
 * - Left out: the default of the option, or else no limit.
 *
 * A delay, an interval, a grace period or a target, such as `slaMs`, is not a timeout: 0 means
 * at once.
 *
 * `setTimeout()` runs after 1 ms when its delay is above 2^31 - 1, `Infinity` or `NaN`, so a
 * limit from a caller must not go to it unchecked. human-in-the-loop uses this module too.
 *
 * @internal
 */

/** The longest delay that setTimeout accepts, almost 25 days */
export const MAX_DELAY_MS = 2 ** 31 - 1

/** The latest time that a Date can hold */
const MAX_TIME = 8.64e15

/** Throw unless a limit is 0 or more. Without a value there is nothing to check. */
export function checkDelay(name: string, ms: number | null | undefined): void {
  if (ms == null || (typeof ms === 'number' && ms >= 0)) return
  throw new RangeError(`${name} must be 0 or more milliseconds, or Infinity, but is ${ms}`)
}

/** A checked limit in which 0 means no limit, for data that cannot hold `Infinity`, such as JSON */
export function limitOrZero(name: string, ms: number | null | undefined): number {
  checkDelay(name, ms)
  return ms == null || ms === Infinity ? 0 : ms
}

/** Like setTimeout, but `Infinity` starts no timer, and a longer delay is cut to MAX_DELAY_MS */
export function startTimer(run: () => void, ms: number): ReturnType<typeof setTimeout> | undefined {
  return ms === Infinity ? undefined : setTimeout(run, Math.min(ms, MAX_DELAY_MS))
}

/** Like setInterval, with the limits of `startTimer()` */
export function startInterval(
  run: () => void,
  ms: number
): ReturnType<typeof setInterval> | undefined {
  return ms === Infinity ? undefined : setInterval(run, Math.min(ms, MAX_DELAY_MS))
}

/** Wait for a promise, and throw when it takes longer. Without a limit, or with 0, wait on. */
export async function withinTime<T>(
  promise: Promise<T>,
  ms: number | undefined,
  message: string | Error
): Promise<T> {
  if (!ms) return promise
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<never>((_, reject) => {
    timer = startTimer(() => reject(typeof message === 'string' ? new Error(message) : message), ms)
  })
  try {
    return await Promise.race([promise, limit])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/** The time some milliseconds after another, or the latest possible one */
export function dateAfter(start: Date, ms: number): Date {
  return new Date(Math.min(start.getTime() + ms, MAX_TIME))
}
