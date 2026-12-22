/**
 * Schedule registration using natural language
 *
 * Usage:
 *   every.hour($ => { ... })
 *   every.Thursday.at8am($ => { ... })
 *   every.weekday.at9am($ => { ... })
 *   every('hour during business hours', $ => { ... })
 *   every('first Monday of the month at 9am', $ => { ... })
 */

import type {
  ScheduleHandler,
  ScheduleRegistration,
  ScheduleInterval,
  EveryProxyTarget,
  EveryProxy,
  EveryProxyHandler,
  DayScheduleProxyHandler,
} from './types.js'
import { PLURAL_UNITS, isPluralUnitKey } from './types.js'

/**
 * Registry of schedule handlers
 */
const scheduleRegistry: ScheduleRegistration[] = []

/**
 * Get all registered schedule handlers
 */
export function getScheduleHandlers(): ScheduleRegistration[] {
  return [...scheduleRegistry]
}

/**
 * Clear all registered schedule handlers
 */
export function clearScheduleHandlers(): void {
  scheduleRegistry.length = 0
}

/**
 * Register a schedule handler directly
 */
export function registerScheduleHandler(
  interval: ScheduleInterval,
  handler: ScheduleHandler
): void {
  scheduleRegistry.push({
    interval,
    handler,
    source: handler.toString(),
  })
}

/**
 * Well-known cron patterns for common schedules
 */
export const KNOWN_PATTERNS: Record<string, string> = {
  // Time units
  'second': '* * * * * *',
  'minute': '* * * * *',
  'hour': '0 * * * *',
  'day': '0 0 * * *',
  'week': '0 0 * * 0',
  'month': '0 0 1 * *',
  'year': '0 0 1 1 *',

  // Days of week
  'Monday': '0 0 * * 1',
  'Tuesday': '0 0 * * 2',
  'Wednesday': '0 0 * * 3',
  'Thursday': '0 0 * * 4',
  'Friday': '0 0 * * 5',
  'Saturday': '0 0 * * 6',
  'Sunday': '0 0 * * 0',

  // Common patterns
  'weekday': '0 0 * * 1-5',
  'weekend': '0 0 * * 0,6',
  'midnight': '0 0 * * *',
  'noon': '0 12 * * *',
}

/**
 * Time suffixes for day-based schedules
 */
const TIME_PATTERNS: Record<string, { hour: number; minute: number }> = {
  'at6am': { hour: 6, minute: 0 },
  'at7am': { hour: 7, minute: 0 },
  'at8am': { hour: 8, minute: 0 },
  'at9am': { hour: 9, minute: 0 },
  'at10am': { hour: 10, minute: 0 },
  'at11am': { hour: 11, minute: 0 },
  'at12pm': { hour: 12, minute: 0 },
  'atnoon': { hour: 12, minute: 0 },
  'at1pm': { hour: 13, minute: 0 },
  'at2pm': { hour: 14, minute: 0 },
  'at3pm': { hour: 15, minute: 0 },
  'at4pm': { hour: 16, minute: 0 },
  'at5pm': { hour: 17, minute: 0 },
  'at6pm': { hour: 18, minute: 0 },
  'at7pm': { hour: 19, minute: 0 },
  'at8pm': { hour: 20, minute: 0 },
  'at9pm': { hour: 21, minute: 0 },
  'atmidnight': { hour: 0, minute: 0 },
}

/**
 * Parse a known pattern or return null
 */
function parseKnownPattern(pattern: string): string | null {
  return KNOWN_PATTERNS[pattern] ?? null
}

/**
 * Combine a day pattern with a time pattern
 */
function combineWithTime(baseCron: string, time: { hour: number; minute: number }): string {
  const parts = baseCron.split(' ')
  parts[0] = String(time.minute)
  parts[1] = String(time.hour)
  return parts.join(' ')
}

/**
 * AI-powered cron conversion (placeholder - will use ai-functions)
 */
let cronConverter: ((description: string) => Promise<string>) | null = null

/**
 * Set the AI cron converter function
 */
export function setCronConverter(converter: (description: string) => Promise<string>): void {
  cronConverter = converter
}

/**
 * Convert natural language to cron expression
 */
export async function toCron(description: string): Promise<string> {
  assertConvertible(description)

  // First check known patterns
  const known = parseKnownPattern(description)
  if (known) return known

  // If we have an AI converter, use it
  if (cronConverter) {
    return cronConverter(description)
  }

  // Otherwise, it's already a cron expression
  return description
}

/**
 * Throw if a description needs a converter and there is none
 */
export function assertConvertible(description: string): void {
  if (cronConverter || parseKnownPattern(description)) return
  if (/^[\d\*\-\/\,\s]+$/.test(description)) return
  throw new Error(
    `Unknown schedule pattern: "${description}". ` +
    `Set up AI conversion with setCronConverter() for natural language schedules.`
  )
}

/**
 * Schedule registration callback type
 * Used by createTypedEveryProxy to customize handler registration
 */
export type EveryProxyRegistrationCallback = (
  interval: ScheduleInterval,
  handler: ScheduleHandler
) => void

/**
 * Create a typed EveryProxy with proper TypeScript generics
 *
 * This factory function creates a callable proxy that supports:
 *   - Direct calls: every('natural language', handler)
 *   - Simple patterns: every.hour(handler)
 *   - Day + time: every.Monday.at9am(handler)
 *   - Intervals: every.minutes(30)(handler)
 *
 * @param registerCallback - Function called when a handler is registered
 * @returns A properly typed EveryProxy
 *
 * @example
 * ```ts
 * // Create proxy with custom registration
 * const myEvery = createTypedEveryProxy((interval, handler) => {
 *   myRegistry.push({ interval, handler })
 * })
 *
 * myEvery.hour(handler) // Properly typed!
 * myEvery.Monday.at9am(handler) // Chained access typed!
 * ```
 */
export function createTypedEveryProxy(registerCallback: EveryProxyRegistrationCallback): EveryProxy {
  // Create typed handler for day schedule patterns with time modifiers
  const createDayScheduleHandler = (
    pattern: string,
    prop: string
  ): DayScheduleProxyHandler => ({
    get(
      _target: (handler: ScheduleHandler) => void,
      timeKey: string,
      _receiver: unknown
    ): ((handler: ScheduleHandler) => void) | undefined {
      const time = TIME_PATTERNS[timeKey]
      if (time) {
        const cron = combineWithTime(pattern, time)
        return (handlerFn: ScheduleHandler) => {
          registerCallback({ type: 'cron', expression: cron, natural: `${prop}.${timeKey}` }, handlerFn)
        }
      }
      return undefined
    },
    apply(
      _target: (handler: ScheduleHandler) => void,
      _thisArg: unknown,
      args: [ScheduleHandler]
    ): void {
      registerCallback({ type: 'cron', expression: pattern, natural: prop }, args[0])
    }
  })

  // Create the main EveryProxy handler
  const everyHandler: EveryProxyHandler = {
    get(
      _target: EveryProxyTarget,
      prop: string,
      _receiver: unknown
    ): unknown {
      // Check if it's a known pattern
      const pattern = KNOWN_PATTERNS[prop]
      if (pattern) {
        // Return an object that can either be called directly or have time accessors
        const result = (handlerFn: ScheduleHandler) => {
          registerCallback({ type: 'cron', expression: pattern, natural: prop }, handlerFn)
        }
        // Add time accessors with typed handler
        return new Proxy(result, createDayScheduleHandler(pattern, prop))
      }

      // Check for plural time units (e.g., seconds(5), minutes(30))
      // Using type guard and typed constant for type-safe interval creation
      if (isPluralUnitKey(prop)) {
        const intervalType = PLURAL_UNITS[prop]
        return (value: number) => (handlerFn: ScheduleHandler) => {
          registerCallback({ type: intervalType, value, natural: `${value} ${prop}` }, handlerFn)
        }
      }

      return undefined
    },

    apply(
      _target: EveryProxyTarget,
      _thisArg: unknown,
      args: [string, ScheduleHandler]
    ): void {
      // Called as every('natural language description', handler)
      const [description, handler] = args

      if (typeof description === 'string' && typeof handler === 'function') {
        // Register with natural language - will be converted to cron at runtime
        registerCallback({ type: 'natural', description }, handler)
      }
    }
  }

  // Create callable target with proper typing
  // The function serves as the Proxy target - actual behavior is in the handler's apply trap
  const target: EveryProxyTarget = function(_description: string, _handler: ScheduleHandler) {}
  return new Proxy(target, everyHandler) as EveryProxy
}

/**
 * Create the `every` proxy using the global schedule registry
 *
 * This is the default implementation that uses registerScheduleHandler
 * for backward compatibility with the standalone `every` export.
 */
function createEveryProxy(): EveryProxy {
  return createTypedEveryProxy(registerScheduleHandler)
}

/**
 * The `every` function/object for registering scheduled handlers
 *
 * @example
 * ```ts
 * import { every } from 'ai-workflows'
 *
 * // Simple intervals
 * every.hour($ => $.log('Hourly task'))
 * every.day($ => $.log('Daily task'))
 *
 * // Day + time combinations
 * every.Monday.at9am($ => $.log('Monday morning standup'))
 * every.weekday.at8am($ => $.log('Workday start'))
 * every.Friday.at5pm($ => $.log('End of week report'))
 *
 * // Plural intervals with values
 * every.minutes(30)($ => $.log('Every 30 minutes'))
 * every.hours(4)($ => $.log('Every 4 hours'))
 *
 * // Natural language (requires AI converter)
 * every('hour during business hours', $ => { ... })
 * every('first Monday of the month at 9am', $ => { ... })
 * every('every 15 minutes between 9am and 5pm on weekdays', $ => { ... })
 * ```
 */
export const every = createEveryProxy()

/**
 * Convert interval to milliseconds (for simulation/testing)
 */
export function intervalToMs(interval: ScheduleInterval): number {
  switch (interval.type) {
    case 'second':
      return (interval.value ?? 1) * 1000
    case 'minute':
      return (interval.value ?? 1) * 60 * 1000
    case 'hour':
      return (interval.value ?? 1) * 60 * 60 * 1000
    case 'day':
      return (interval.value ?? 1) * 24 * 60 * 60 * 1000
    case 'week':
      return (interval.value ?? 1) * 7 * 24 * 60 * 60 * 1000
    case 'cron':
    case 'natural':
      // Cron/natural expressions need special handling
      return 0
  }
}

/**
 * Format interval for display
 */
export function formatInterval(interval: ScheduleInterval): string {
  if ('natural' in interval && interval.natural) {
    return interval.natural
  }

  switch (interval.type) {
    case 'second':
      return interval.value && interval.value > 1
        ? `every ${interval.value} seconds`
        : 'every second'
    case 'minute':
      return interval.value && interval.value > 1
        ? `every ${interval.value} minutes`
        : 'every minute'
    case 'hour':
      return interval.value && interval.value > 1
        ? `every ${interval.value} hours`
        : 'every hour'
    case 'day':
      return interval.value && interval.value > 1
        ? `every ${interval.value} days`
        : 'every day'
    case 'week':
      return interval.value && interval.value > 1
        ? `every ${interval.value} weeks`
        : 'every week'
    case 'cron':
      return `cron: ${interval.expression}${interval.timezone ? ` (${interval.timezone})` : ''}`
    case 'natural':
      return interval.description
  }
}
