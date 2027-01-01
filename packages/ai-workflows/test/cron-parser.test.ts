import { describe, it, expect } from 'vitest'
import {
  parseCron,
  matchesCron,
  getNextCronDate,
  getNextCronDateInZone,
  getNextCronMs,
} from '../src/cron-parser.js'

describe('parseCron', () => {
  it.each(['0 0 31 2 *', '0 0 30 Feb *', '0 0 31 4,6,9,11 *', '0 0 0 31 2 *', '0 0 * * 5-1'])(
    'refuses %s, which never runs',
    (expression) => {
      expect(() => parseCron(expression)).toThrow(/never|Invalid cron/)
    }
  )

  it.each(['0 0 29 2 *', '0 0 31 2,3 *', '0 0 31 2 1'])('accepts %s', (expression) => {
    expect(getNextCronDate(parseCron(expression))).toBeInstanceOf(Date)
  })

  describe('basic parsing', () => {
    it('should parse * * * * * (every minute)', () => {
      const cron = parseCron('* * * * *')
      expect(cron.minutes).toHaveLength(60) // 0-59
      expect(cron.hours).toHaveLength(24) // 0-23
      expect(cron.daysOfMonth).toHaveLength(31) // 1-31
      expect(cron.months).toHaveLength(12) // 1-12
      expect(cron.daysOfWeek).toHaveLength(7) // 0-6
    })

    it('should parse 0 * * * * (every hour at minute 0)', () => {
      const cron = parseCron('0 * * * *')
      expect(cron.minutes).toEqual([0])
      expect(cron.hours).toHaveLength(24)
    })

    it('should parse 0 9 * * * (every day at 9am)', () => {
      const cron = parseCron('0 9 * * *')
      expect(cron.minutes).toEqual([0])
      expect(cron.hours).toEqual([9])
    })

    it('should parse 0 9 * * 1 (every Monday at 9am)', () => {
      const cron = parseCron('0 9 * * 1')
      expect(cron.minutes).toEqual([0])
      expect(cron.hours).toEqual([9])
      expect(cron.daysOfWeek).toEqual([1])
    })

    it('should parse 0 0 1 * * (first of every month at midnight)', () => {
      const cron = parseCron('0 0 1 * *')
      expect(cron.minutes).toEqual([0])
      expect(cron.hours).toEqual([0])
      expect(cron.daysOfMonth).toEqual([1])
    })
  })

  describe('ranges', () => {
    it('should parse 0 9-17 * * * (every hour from 9am to 5pm)', () => {
      const cron = parseCron('0 9-17 * * *')
      expect(cron.hours).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17])
    })

    it('should parse 0 0 * * 1-5 (weekdays)', () => {
      const cron = parseCron('0 0 * * 1-5')
      expect(cron.daysOfWeek).toEqual([1, 2, 3, 4, 5])
    })
  })

  describe('lists', () => {
    it('should parse 0 9,12,17 * * * (at 9am, noon, and 5pm)', () => {
      const cron = parseCron('0 9,12,17 * * *')
      expect(cron.hours).toEqual([9, 12, 17])
    })

    it('should parse 0 0 * * 0,6 (weekends)', () => {
      const cron = parseCron('0 0 * * 0,6')
      expect(cron.daysOfWeek).toEqual([0, 6])
    })
  })

  describe('steps', () => {
    it('should parse */5 * * * * (every 5 minutes)', () => {
      const cron = parseCron('*/5 * * * *')
      expect(cron.minutes).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55])
    })

    it('should parse */15 * * * * (every 15 minutes)', () => {
      const cron = parseCron('*/15 * * * *')
      expect(cron.minutes).toEqual([0, 15, 30, 45])
    })

    it('should parse 0-30/5 * * * * (every 5 minutes for first half hour)', () => {
      const cron = parseCron('0-30/5 * * * *')
      expect(cron.minutes).toEqual([0, 5, 10, 15, 20, 25, 30])
    })

    it('should parse 0 */2 * * * (every 2 hours)', () => {
      const cron = parseCron('0 */2 * * *')
      expect(cron.hours).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22])
    })
  })

  describe('day names', () => {
    it('should parse 0 9 * * Mon (Monday at 9am)', () => {
      const cron = parseCron('0 9 * * Mon')
      expect(cron.daysOfWeek).toEqual([1])
    })

    it('should parse 0 9 * * Mon-Fri (weekdays)', () => {
      const cron = parseCron('0 9 * * Mon-Fri')
      expect(cron.daysOfWeek).toEqual([1, 2, 3, 4, 5])
    })

    it('should parse 0 9 * * Sat,Sun (weekends)', () => {
      const cron = parseCron('0 9 * * Sat,Sun')
      expect(cron.daysOfWeek).toEqual([0, 6])
    })
  })

  describe('month names', () => {
    it('should parse 0 0 1 Jan * (New Year)', () => {
      const cron = parseCron('0 0 1 Jan *')
      expect(cron.months).toEqual([1])
    })

    it('should parse 0 0 1 Jan,Jul * (Jan and July)', () => {
      const cron = parseCron('0 0 1 Jan,Jul *')
      expect(cron.months).toEqual([1, 7])
    })
  })

  describe('6-field expressions with seconds', () => {
    it('should parse * * * * * * (every second)', () => {
      const cron = parseCron('* * * * * *')
      expect(cron.seconds).toHaveLength(60)
    })

    it('should parse 0 0 9 * * 1 (Monday at 9am, second 0)', () => {
      const cron = parseCron('0 0 9 * * 1')
      expect(cron.seconds).toEqual([0])
      expect(cron.minutes).toEqual([0])
      expect(cron.hours).toEqual([9])
      expect(cron.daysOfWeek).toEqual([1])
    })

    it('should parse */10 * * * * * (every 10 seconds)', () => {
      const cron = parseCron('*/10 * * * * *')
      expect(cron.seconds).toEqual([0, 10, 20, 30, 40, 50])
    })
  })

  describe('error handling', () => {
    it('should throw for invalid field count', () => {
      expect(() => parseCron('* * *')).toThrow('expected 5 or 6 fields')
      expect(() => parseCron('* * * * * * *')).toThrow('expected 5 or 6 fields')
    })

    it('should throw for invalid field values', () => {
      expect(() => parseCron('60 * * * *')).toThrow('Invalid cron field value')
      expect(() => parseCron('* 24 * * *')).toThrow('Invalid cron field value')
      expect(() => parseCron('* * 32 * *')).toThrow('Invalid cron field value')
      expect(() => parseCron('* * * 13 *')).toThrow('Invalid cron field value')
      expect(() => parseCron('* * * * 7')).toThrow('Invalid cron field value')
    })
  })

  describe('wildcard tracking', () => {
    it('should track day-of-month wildcard', () => {
      const cron = parseCron('0 9 * * 1')
      expect(cron.dayOfMonthWildcard).toBe(true)
      expect(cron.dayOfWeekWildcard).toBe(false)
    })

    it('should track day-of-week wildcard', () => {
      const cron = parseCron('0 9 15 * *')
      expect(cron.dayOfMonthWildcard).toBe(false)
      expect(cron.dayOfWeekWildcard).toBe(true)
    })

    it('should track both wildcards', () => {
      const cron = parseCron('0 9 * * *')
      expect(cron.dayOfMonthWildcard).toBe(true)
      expect(cron.dayOfWeekWildcard).toBe(true)
    })
  })
})

describe('matchesCron', () => {
  it('should match * * * * * for any time', () => {
    const cron = parseCron('* * * * *')
    expect(matchesCron(new Date('2024-01-15T10:30:00'), cron)).toBe(true)
    expect(matchesCron(new Date('2024-06-20T23:59:00'), cron)).toBe(true)
  })

  it('should match specific minute', () => {
    const cron = parseCron('30 * * * *')
    expect(matchesCron(new Date('2024-01-15T10:30:00'), cron)).toBe(true)
    expect(matchesCron(new Date('2024-01-15T10:31:00'), cron)).toBe(false)
  })

  it('should match specific hour', () => {
    const cron = parseCron('0 9 * * *')
    expect(matchesCron(new Date('2024-01-15T09:00:00'), cron)).toBe(true)
    expect(matchesCron(new Date('2024-01-15T10:00:00'), cron)).toBe(false)
  })

  it('should match specific day of week', () => {
    const cron = parseCron('0 9 * * 1') // Monday
    // Jan 15, 2024 is a Monday
    expect(matchesCron(new Date('2024-01-15T09:00:00'), cron)).toBe(true)
    // Jan 16, 2024 is a Tuesday
    expect(matchesCron(new Date('2024-01-16T09:00:00'), cron)).toBe(false)
  })

  it('should match specific day of month', () => {
    const cron = parseCron('0 9 15 * *')
    expect(matchesCron(new Date('2024-01-15T09:00:00'), cron)).toBe(true)
    expect(matchesCron(new Date('2024-01-16T09:00:00'), cron)).toBe(false)
  })

  it('should match specific month', () => {
    const cron = parseCron('0 9 15 6 *') // June 15 at 9am
    expect(matchesCron(new Date('2024-06-15T09:00:00'), cron)).toBe(true)
    expect(matchesCron(new Date('2024-07-15T09:00:00'), cron)).toBe(false)
  })

  it('should use OR logic when both day-of-month and day-of-week are specified', () => {
    // 15th of month OR Monday
    const cron = parseCron('0 9 15 * 1')
    // Jan 15, 2024 is a Monday (matches both)
    expect(matchesCron(new Date('2024-01-15T09:00:00'), cron)).toBe(true)
    // Jan 22, 2024 is a Monday (day of week matches)
    expect(matchesCron(new Date('2024-01-22T09:00:00'), cron)).toBe(true)
    // Feb 15, 2024 is a Thursday (day of month matches)
    expect(matchesCron(new Date('2024-02-15T09:00:00'), cron)).toBe(true)
    // Jan 23, 2024 is a Tuesday, not the 15th (neither matches)
    expect(matchesCron(new Date('2024-01-23T09:00:00'), cron)).toBe(false)
  })

  it('should match 6-field expression with seconds', () => {
    const cron = parseCron('30 * * * * *') // At second 30
    expect(matchesCron(new Date('2024-01-15T10:30:30'), cron)).toBe(true)
    expect(matchesCron(new Date('2024-01-15T10:30:31'), cron)).toBe(false)
  })
})

describe('getNextCronDate', () => {
  it('should find next minute for * * * * *', () => {
    const cron = parseCron('* * * * *')
    const from = new Date('2024-01-15T10:30:00')
    const next = getNextCronDate(cron, from)
    expect(next).not.toBeNull()
    expect(next!.getTime()).toBeGreaterThan(from.getTime())
  })

  it('should find next occurrence of 0 * * * *', () => {
    const cron = parseCron('0 * * * *')
    const from = new Date('2024-01-15T10:30:00')
    const next = getNextCronDate(cron, from)
    expect(next).not.toBeNull()
    expect(next!.getMinutes()).toBe(0)
    expect(next!.getHours()).toBe(11) // Next hour
  })

  it('should find next Monday for 0 9 * * 1', () => {
    const cron = parseCron('0 9 * * 1')
    // Jan 16, 2024 is a Tuesday
    const from = new Date('2024-01-16T10:00:00')
    const next = getNextCronDate(cron, from)
    expect(next).not.toBeNull()
    expect(next!.getDay()).toBe(1) // Monday
    expect(next!.getHours()).toBe(9)
    expect(next!.getMinutes()).toBe(0)
    // Should be Jan 22, 2024
    expect(next!.getDate()).toBe(22)
  })

  it('should find next 15th for 0 9 15 * *', () => {
    const cron = parseCron('0 9 15 * *')
    const from = new Date('2024-01-16T10:00:00')
    const next = getNextCronDate(cron, from)
    expect(next).not.toBeNull()
    expect(next!.getDate()).toBe(15)
    expect(next!.getMonth()).toBe(1) // February
    expect(next!.getHours()).toBe(9)
  })

  it('should handle year rollover', () => {
    const cron = parseCron('0 0 1 1 *') // Jan 1 at midnight
    const from = new Date('2024-06-15T10:00:00')
    const next = getNextCronDate(cron, from)
    expect(next).not.toBeNull()
    expect(next!.getFullYear()).toBe(2025)
    expect(next!.getMonth()).toBe(0) // January
    expect(next!.getDate()).toBe(1)
  })

  it.each(['2024-12-31T00:00:00', '2025-01-31T00:00:00'])(
    'keeps February when advancing from %s',
    (from) => {
      const cron = parseCron('0 9 1 2 *')
      expect(getNextCronDate(cron, new Date(from))).toEqual(new Date('2025-02-01T09:00:00'))
    }
  )

  it('should handle */5 step', () => {
    const cron = parseCron('*/5 * * * *')
    const from = new Date('2024-01-15T10:32:00')
    const next = getNextCronDate(cron, from)
    expect(next).not.toBeNull()
    expect(next!.getMinutes()).toBe(35) // Next 5-minute mark
  })
})

describe('getNextCronMs', () => {
  it('should return milliseconds until next occurrence', () => {
    const cron = parseCron('0 * * * *') // Every hour at minute 0
    const from = new Date('2024-01-15T10:30:00')
    const ms = getNextCronMs(cron, from)
    expect(ms).not.toBeNull()
    // Should be ~30 minutes (1800000ms)
    expect(ms).toBe(30 * 60 * 1000)
  })

  it('should return positive milliseconds', () => {
    const cron = parseCron('* * * * *')
    const ms = getNextCronMs(cron)
    expect(ms).not.toBeNull()
    expect(ms).toBeGreaterThan(0)
  })
})

describe('getNextCronDateInZone', () => {
  const next = (expression: string, from: string, timezone = 'America/New_York') =>
    getNextCronDateInZone(parseCron(expression), timezone, new Date(from))?.toISOString()

  it('uses the wall clock of the timezone', () => {
    expect(next('0 9 * * *', '2026-01-05T13:59:59Z')).toBe('2026-01-05T14:00:00.000Z')
    expect(next('0 9 * * *', '2026-01-05T14:00:00Z')).toBe('2026-01-06T14:00:00.000Z')
    expect(next('30 0 1 * *', '2026-01-31T17:00:00Z', 'Asia/Kolkata')).toBe(
      '2026-01-31T19:00:00.000Z'
    )
    expect(next('0 0 29 2 *', '2026-01-01T00:00:00Z', 'UTC')).toBe('2028-02-29T00:00:00.000Z')
    const never = { ...parseCron('0 0 31 * *'), months: [2] }
    expect(getNextCronDateInZone(never, 'UTC', new Date('2026-01-01T00:00:00Z'))).toBeNull()
  })

  it('runs a skipped time once, just after the clocks go forward', () => {
    // 02:30 does not exist on 8 March 2026.
    expect(next('30 2 * * *', '2026-03-07T12:00:00Z')).toBe('2026-03-08T07:30:00.000Z')
    expect(next('30 2 * * *', '2026-03-08T07:30:00Z')).toBe('2026-03-09T06:30:00.000Z')
    // Midnight does not exist in Cairo on 24 April 2026.
    expect(next('0 0 * * *', '2026-04-23T12:00:00Z', 'Africa/Cairo')).toBe(
      '2026-04-23T22:00:00.000Z'
    )
  })

  it('runs a repeated time once, but an all-day schedule through both hours', () => {
    // 01:30 happens twice on 1 November 2026.
    expect(next('30 1 * * *', '2026-11-01T00:00:00Z')).toBe('2026-11-01T05:30:00.000Z')
    expect(next('30 1 * * *', '2026-11-01T05:30:00Z')).toBe('2026-11-02T06:30:00.000Z')
    expect(next('30 * * * *', '2026-11-01T05:30:00Z')).toBe('2026-11-01T06:30:00.000Z')
  })

  it('moves a skipped time by as much as the clocks go forward', () => {
    // Lord Howe Island goes from 02:00 to 02:30, at 15:30 UTC
    const lordHowe = (expression: string, from: string) =>
      next(expression, from, 'Australia/Lord_Howe')
    expect(lordHowe('0 2 * * *', '2026-10-03T12:00:00Z')).toBe('2026-10-03T15:30:00.000Z')
    expect(lordHowe('0 2 * * *', '2026-10-03T15:30:00Z')).toBe('2026-10-04T15:00:00.000Z')
    expect(lordHowe('15 2 * * *', '2026-10-03T12:00:00Z')).toBe('2026-10-03T15:45:00.000Z')
    expect(lordHowe('45 2 * * *', '2026-10-03T12:00:00Z')).toBe('2026-10-03T15:45:00.000Z')
    expect(lordHowe('0,30 2 * * *', '2026-10-03T15:30:00Z')).toBe('2026-10-04T15:00:00.000Z')
    expect(lordHowe('0 3 * * *', '2026-10-03T12:00:00Z')).toBe('2026-10-03T16:00:00.000Z')
    // The Troll station goes from 01:00 to 03:00
    expect(next('15 2 * * *', '2026-03-28T12:00:00Z', 'Antarctica/Troll')).toBe(
      '2026-03-29T02:15:00.000Z'
    )
  })

  it('runs a repeated time once when the clocks go back by half an hour', () => {
    // Lord Howe Island goes from 02:00 to 01:30, at 15:00 UTC
    const lordHowe = (expression: string, from: string) =>
      next(expression, from, 'Australia/Lord_Howe')
    expect(lordHowe('45 1 * * *', '2026-04-04T12:00:00Z')).toBe('2026-04-04T14:45:00.000Z')
    expect(lordHowe('45 1 * * *', '2026-04-04T14:45:00Z')).toBe('2026-04-05T15:15:00.000Z')
    expect(lordHowe('0 2 * * *', '2026-04-04T12:00:00Z')).toBe('2026-04-04T15:30:00.000Z')
  })

  it('stops at a change that is not at a full hour', () => {
    // Chatham goes from 03:45 to 02:45, and from 02:45 to 03:45, at 14:00 UTC
    const chatham = (expression: string, from: string) => next(expression, from, 'Pacific/Chatham')
    expect(chatham('50 3 * * *', '2026-04-04T12:00:00Z')).toBe('2026-04-04T15:05:00.000Z')
    expect(chatham('50 2 * * *', '2026-04-04T12:00:00Z')).toBe('2026-04-04T13:05:00.000Z')
    expect(chatham('50 2 * * *', '2026-04-04T13:05:00Z')).toBe('2026-04-05T14:05:00.000Z')
    expect(chatham('50 3 * * *', '2026-09-26T12:00:00Z')).toBe('2026-09-26T14:05:00.000Z')
    // Pyongyang went from 23:30 to 00:00 of 5 May 2018, at 15:00 UTC
    const pyongyang = (expression: string) =>
      next(expression, '2018-05-04T12:00:00Z', 'Asia/Pyongyang')
    expect(pyongyang('0 0 * * *')).toBe('2018-05-04T15:00:00.000Z')
    expect(pyongyang('45 23 4 5 *')).toBe('2018-05-04T15:15:00.000Z')
    expect(pyongyang('0 * 5 5 *')).toBe('2018-05-04T15:00:00.000Z')
  })

  it('takes the day of a skipped time from before the clocks go forward', () => {
    // Nuuk goes from Saturday 23:00 to Sunday 00:00, at 01:00 UTC
    const nuuk = (expression: string, from: string) => next(expression, from, 'America/Nuuk')
    expect(nuuk('0 23 * * 6', '2026-03-28T12:00:00Z')).toBe('2026-03-29T01:00:00.000Z')
    expect(nuuk('0 23 * * 6', '2026-03-29T01:00:00Z')).toBe('2026-04-05T00:00:00.000Z')
    expect(nuuk('30 23 28 3 *', '2026-03-28T12:00:00Z')).toBe('2026-03-29T01:30:00.000Z')
    expect(nuuk('0 0 * * 0', '2026-03-28T12:00:00Z')).toBe('2026-03-29T01:00:00.000Z')
    expect(nuuk('0 23 * * 0', '2026-03-28T12:00:00Z')).toBe('2026-03-30T00:00:00.000Z')
    // And back from Sunday 00:00 to Saturday 23:00
    expect(nuuk('0 23 * * 6', '2026-10-24T12:00:00Z')).toBe('2026-10-25T00:00:00.000Z')
    expect(nuuk('0 23 * * 6', '2026-10-25T00:00:00Z')).toBe('2026-11-01T01:00:00.000Z')
  })
})
