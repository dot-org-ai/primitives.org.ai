import { assertTimezone, parseCron } from '../cron-parser.js'
import { assertConvertible, KNOWN_PATTERNS } from '../every.js'
import type { ScheduleInterval, TimeIntervalType } from '../types.js'
import type { ScheduleConfig } from './workflow-builder.js'

/** Patterns that run once on certain days, at midnight unless a time is set */
const isDayPattern = (pattern: string) => pattern.startsWith('0 0 ')

/**
 * Convert a schedule trigger to an interval that runs exactly as declared
 *
 * @throws If the schedule is invalid, or cannot honor its time or timezone
 */
export function resolveScheduleTrigger(
  trigger: Pick<ScheduleConfig, 'schedule' | 'time' | 'timezone'>
): ScheduleInterval {
  const { schedule, time, timezone } = trigger
  const fail = (reason: string) => new Error(`Unsupported schedule "${schedule}": ${reason}`)
  if (timezone !== undefined) assertTimezone(timezone)

  const count = /^(-?[\d.]+|NaN|-?Infinity)\s*(ms|second|minute|hour|day|week)s?$/.exec(schedule)
  // "1 day" means the same as "day"
  const name = count && Number(count[1]) === 1 && count[2] !== 'ms' ? count[2]! : schedule
  const known = Object.hasOwn(KNOWN_PATTERNS, name) ? KNOWN_PATTERNS[name] : undefined

  let expression = known ?? (count ? undefined : readCron(schedule))
  if (time !== undefined) {
    if (known === undefined || !isDayPattern(known) || name === 'midnight') {
      throw fail('at() needs a schedule that names a day, such as "day", "weekday" or "Monday"')
    }
    const { hour, minute } = parseTime(time)
    expression = [minute, hour, ...known.split(' ').slice(2)].join(' ')
  }
  const calendar = known === undefined || isDayPattern(known) || name === 'noon'
  if (timezone !== undefined && !(expression !== undefined && calendar)) {
    throw fail('timezone() needs a schedule that names a day, or a cron expression')
  }

  if (expression !== undefined) {
    const natural = [name, time && `at ${time}`, timezone].filter(Boolean).join(' ')
    return { type: 'cron', expression, natural, ...(timezone !== undefined && { timezone }) }
  }
  if (count) {
    const value = Number(count[1])
    if (!Number.isSafeInteger(value) || value < 1) {
      throw fail('the interval must be a positive whole number')
    }
    if (count[2] === 'ms') return { type: 'second', value: value / 1000, natural: schedule }
    return { type: count[2] as TimeIntervalType, value, natural: `${value} ${count[2]}s` }
  }
  // Converted when the workflow starts, by the converter given to setCronConverter()
  assertConvertible(schedule)
  return { type: 'natural', description: schedule }
}

const CRON_CHARACTERS =
  /^(?:[\d*\-/,\s]|\b(?:sun|mon|tue|wed|thu|fri|sat|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b)+$/i

/** The schedule if it is a cron expression. Words are left for the natural language converter. */
function readCron(schedule: string): string | undefined {
  try {
    parseCron(schedule)
    return schedule
  } catch (error) {
    if (!CRON_CHARACTERS.test(schedule)) return undefined
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`Invalid cron expression "${schedule}": ${reason}`)
  }
}

function parseTime(time: string): { hour: number; minute: number } {
  const text = time.trim().toLowerCase()
  if (text === 'noon') return { hour: 12, minute: 0 }
  if (text === 'midnight') return { hour: 0, minute: 0 }

  const match = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(text)
  const [, hours, minutes, half] = match ?? []
  const hour = Number(hours)
  const minute = Number(minutes ?? 0)
  const valid = half ? hour >= 1 && hour <= 12 : minutes !== undefined && hour <= 23
  if (!match || !valid || minute > 59) {
    throw new Error(`Invalid time "${time}". Use a time such as "9am", "9:30pm" or "14:30"`)
  }
  return { hour: half ? (hour % 12) + (half === 'pm' ? 12 : 0) : hour, minute }
}
