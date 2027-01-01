/** Schedules of built workflows must run at the declared time, or be refused. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkflowServiceCore } from '../src/worker.js'
import { WorkflowBuilder, type ScheduleTriggerChain } from '../src/worker/workflow-builder.js'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

describe('registerWorkflow schedules', () => {
  let service: WorkflowServiceCore
  let runs: string[]

  beforeEach(() => {
    vi.useFakeTimers()
    service = new WorkflowServiceCore()
    runs = []
  })

  afterEach(() => {
    service.clear()
    vi.useRealTimers()
  })

  type Declare = (
    every: InstanceType<typeof WorkflowBuilder>['every']
  ) => Pick<ScheduleTriggerChain, 'do'>

  function register(declare: Declare): string {
    const builder = WorkflowBuilder.create('scheduled')
    const chain = declare(builder.every.bind(builder) as typeof builder.every)
    return service.registerWorkflow(
      chain
        .do(async () => {
          runs.push(new Date().toISOString())
        })
        .build()
    ).id
  }

  async function run(from: string, ms: number, declare: Declare): Promise<string[]> {
    service.clear()
    runs = []
    vi.setSystemTime(new Date(from))
    await service.start(register(declare))
    await vi.advanceTimersByTimeAsync(ms)
    return runs
  }

  it('runs at the time and in the timezone, across a daylight saving change', async () => {
    // New York moves from UTC-5 to UTC-4 on 8 March 2026.
    expect(
      await run('2026-03-06T20:00:00Z', 3 * DAY, (every) =>
        every('day').at('9am').timezone('America/New_York')
      )
    ).toEqual(['2026-03-07T14:00:00.000Z', '2026-03-08T13:00:00.000Z', '2026-03-09T13:00:00.000Z'])
  })

  it('uses the day of the week in the timezone', async () => {
    // Monday 08:30 in Tokyo is Sunday evening in UTC.
    expect(
      await run('2026-01-01T00:00:00Z', 8 * DAY, (every) =>
        every('Monday').at('8:30am').timezone('Asia/Tokyo')
      )
    ).toEqual(['2026-01-04T23:30:00.000Z'])
  })

  it('applies a timezone to a cron expression and to a day without a time', async () => {
    expect(
      await run('2026-01-05T00:00:00Z', DAY, (every) =>
        every('0 9 * * 1-5').timezone('Europe/Paris')
      )
    ).toEqual(['2026-01-05T08:00:00.000Z'])
    expect(
      await run('2026-01-05T00:00:00Z', DAY, (every) => every('day').timezone('Asia/Kolkata'))
    ).toEqual(['2026-01-05T18:30:00.000Z'])
  })

  it.each([
    ['9am', 9, 0],
    ['9:15 PM', 21, 15],
    ['14:30', 14, 30],
    ['12am', 0, 0],
    ['12pm', 12, 0],
    ['noon', 12, 0],
    ['midnight', 0, 0],
  ])('understands the time %s', async (time, hour, minute) => {
    const [at] = await run('2026-01-05T00:00:01Z', DAY, (every) =>
      every('day').at(time).timezone('UTC')
    )
    expect(new Date(at!).getUTCHours()).toBe(hour)
    expect(new Date(at!).getUTCMinutes()).toBe(minute)
  })

  it('uses host time without a timezone', async () => {
    const [at] = await run('2026-01-05T00:00:00Z', DAY, (every) => every('day').at('9am'))
    expect(new Date(at!).getHours()).toBe(9)
  })

  it('runs every N days and weeks', async () => {
    expect(await run('2026-01-05T00:00:00Z', 5 * DAY, (every) => every(2).days())).toEqual([
      '2026-01-07T00:00:00.000Z',
      '2026-01-09T00:00:00.000Z',
    ])
    runs = []
    // Longer than the largest delay that a native timer accepts
    expect(await run('2026-01-05T00:00:00Z', 57 * DAY, (every) => every('4 weeks'))).toEqual([
      '2026-02-02T00:00:00.000Z',
      '2026-03-02T00:00:00.000Z',
    ])
  })

  it('still runs simple intervals and named days', async () => {
    expect(await run('2026-01-05T00:00:00Z', 3000, (every) => every('second'))).toHaveLength(3)
    expect(
      await run('2026-01-05T00:00:00Z', 2 * HOUR, (every) => every(30).minutes())
    ).toHaveLength(4)
    expect(await run('2026-01-05T00:00:00Z', 1500, (every) => every('500ms'))).toHaveLength(3)
    expect(await run('2026-01-07T12:00:00Z', 7 * DAY, (every) => every('Monday'))).toHaveLength(1)
  })

  it.each<[string, Declare, RegExp]>([
    ['a time on an hourly schedule', (every) => every('hour').at('9am'), /"hour".*at\(\)/],
    ['a time on an interval', (every) => every(2).days().at('9am'), /"2 days".*at\(\)/],
    ['a time on noon', (every) => every('noon').at('9am'), /"noon".*at\(\)/],
    ['a time on cron', (every) => every('0 9 * * 1').at('10am'), /at\(\)/],
    ['a time on prose', (every) => every('first Monday of the month').at('9am'), /at\(\)/],
    ['a timezone on an interval', (every) => every(5).minutes().timezone('UTC'), /timezone\(\)/],
    ['a timezone on prose', (every) => every('payday').timezone('UTC'), /timezone\(\)/],
    ['an unknown timezone', (every) => every('day').timezone('Mars/Base'), /"Mars\/Base"/],
    ['an ambiguous time', (every) => every('day').at('9'), /time "9"/],
    ['an impossible time', (every) => every('day').at('25:00'), /time "25:00"/],
    ['an impossible 12-hour time', (every) => every('day').at('13pm'), /time "13pm"/],
    ['a zero interval', (every) => every(0).minutes(), /"0 minutes"/],
    ['a negative interval', (every) => every(-1).hours(), /"-1 hours"/],
    ['a fractional interval', (every) => every(1.5).days(), /"1.5 days"/],
    ['an invalid cron expression', (every) => every('0 25 * * *'), /0 25 \* \* \*/],
    ['a day that never comes', (every) => every('0 0 31 2 *'), /0 0 31 2 \*.*never/],
    ['a named day that never comes', (every) => every('0 0 31 Feb *'), /0 0 31 Feb \*.*never/],
  ])('refuses %s', (_name, declare, message) => {
    expect(() => register(declare)).toThrow(message)
    expect(service.list()).toEqual([])
  })

  it('keeps the timezone after a restart and in an exported definition', async () => {
    vi.setSystemTime(new Date('2026-01-05T00:00:00Z'))
    const id = register((every) => every('day').at('9am').timezone('Asia/Tokyo'))
    const schedule = { type: 'cron', expression: '0 9 * * *', timezone: 'Asia/Tokyo' }
    expect(service.getRegisteredSchedules(id)).toMatchObject([schedule])

    await service.start(id)
    await service.restart(id)
    expect(service.getRegisteredSchedules(id)).toMatchObject([schedule])
    await vi.advanceTimersByTimeAsync(DAY)
    // The start is 09:00 in Tokyo, so the next run is a day later.
    expect(runs).toEqual(['2026-01-06T00:00:00.000Z'])

    expect(() =>
      service.createFromDefinition({
        name: 'copy',
        events: [],
        schedules: [{ ...schedule, type: 'cron', timezone: 'Mars/Base' }],
      })
    ).toThrow(/timezone/)
  })
})
