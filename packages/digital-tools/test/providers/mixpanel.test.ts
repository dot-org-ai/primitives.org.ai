/** Mixpanel, answered as its documentation describes: https://docs.mixpanel.com/reference/overview */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMixpanelProvider } from '../../src/providers/analytics/mixpanel.js'

const realFetch = globalThis.fetch
let urls: URL[]
/** Whether Mixpanel accepts the records */
let accepts: boolean
const days = (first: number, second: number) => ({ '2026-01-01': first, '2026-01-02': second })

beforeEach(() => {
  urls = []
  accepts = true
  globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input))
    urls.push(url)
    const { host, pathname, searchParams } = url
    if (host === 'api.mixpanel.com') {
      const status = accepts ? 1 : 0
      if (searchParams.get('verbose') !== '1') return new Response(String(status))
      return Response.json({ status, error: accepts ? null : 'token, missing or empty' })
    }
    if (pathname === '/api/query/events') {
      const values: Record<string, unknown> = {}
      for (const name of JSON.parse(searchParams.get('event')!) as string[]) {
        values[name] = days(1, 2)
      }
      return Response.json({ data: { series: Object.keys(days(0, 0)), values }, legend_size: 1 })
    }
    if (pathname === '/api/query/segmentation') {
      const values = { DE: days(3, 4), FR: days(5, 6) }
      return Response.json({ data: { series: Object.keys(days(0, 0)), values }, legend_size: 2 })
    }
    if (pathname === '/api/query/insights' && searchParams.get('bookmark_id') === '12') {
      const date_range = { from_date: '2026-01-01T00:00:00Z', to_date: '2026-01-02T23:59:59Z' }
      return Response.json({ headers: ['$event'], date_range, series: { Login: days(7, 8) } })
    }
    if (pathname === '/api/query/insights' && searchParams.get('bookmark_id') === '14') {
      const date_range = { from_date: '2026-01-01T00:00:00Z', to_date: '2026-01-02T23:59:59Z' }
      const series = {
        Login: {
          $overall: days(8, 10),
          DE: { pro: days(1, 2), free: days(2, 2) },
          FR: { pro: days(5, 6) },
        },
      }
      return Response.json({ headers: ['$event', 'country', 'plan'], date_range, series })
    }
    return Response.json({ error: 'Not found' }, { status: 404 })
  }) as typeof globalThis.fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
})

async function create() {
  const config = { projectToken: 'test', apiSecret: 'secret' }
  const provider = createMixpanelProvider(config)
  await provider.initialize(config)
  return provider
}
const dateRange = { start: new Date('2026-01-01'), end: new Date('2026-01-02') }

it('knows whether Mixpanel took a record', async () => {
  const provider = await create()
  const all = async () => [
    await provider.track({ event: 'Login', userId: 'ann' }),
    await provider.page!('Home'),
    await provider.identify!('ann', { plan: 'pro' }),
    await provider.alias!('ann', 'guest'),
  ]
  expect(await all()).toEqual([true, true, true, true])
  accepts = false
  expect(await all()).toEqual([false, false, false, false])
})

it('checks its health without an event', async () => {
  const provider = await create()
  expect(await provider.healthCheck()).toMatchObject({ healthy: true, message: 'Connected' })
  expect(urls.map(({ pathname }) => pathname)).toEqual(['/api/query/events'])

  const refused = vi.fn(async () => Response.json({ error: 'Invalid secret' }, { status: 401 }))
  globalThis.fetch = refused as unknown as typeof globalThis.fetch
  expect(await provider.healthCheck()).toMatchObject({ healthy: false, message: 'HTTP 401' })
})

it('says that it cannot check a token without a secret', async () => {
  const provider = createMixpanelProvider({ projectToken: 'test' })
  await provider.initialize({ projectToken: 'test' })
  const fetched = vi.fn(async (_url: string, _init?: RequestInit) => new Response('0'))
  globalThis.fetch = fetched as unknown as typeof globalThis.fetch
  const { healthy, message } = await provider.healthCheck()
  expect(healthy).toBe(true)
  expect(message).toContain('projectToken')
  expect(fetched).toHaveBeenCalledTimes(1)
  expect(fetched.mock.calls[0]![1]?.body).toBeUndefined()

  fetched.mockResolvedValue(new Response('', { status: 503 }))
  expect(await provider.healthCheck()).toMatchObject({ healthy: false, message: 'HTTP 503' })
})

it('counts events by day', async () => {
  const provider = await create()
  expect(await provider.runQuery!({ metrics: ['Login', 'Buy, now'], dateRange })).toEqual({
    rows: [
      { metric: 'Login', ...days(1, 2) },
      { metric: 'Buy, now', ...days(1, 2) },
    ],
    totals: { Login: 3, 'Buy, now': 3 },
    rowCount: 2,
  })
  expect(Object.fromEntries(urls[0]!.searchParams)).toMatchObject({
    from_date: '2026-01-01',
    to_date: '2026-01-02',
    type: 'general',
    unit: 'day',
  })
})

it('counts events by a dimension', async () => {
  const provider = await create()
  const query = { metrics: ['Login'], dimensions: ['country'], dateRange }
  expect(await provider.runQuery!(query)).toEqual({
    rows: [
      { metric: 'Login', country: 'DE', ...days(3, 4) },
      { metric: 'Login', country: 'FR', ...days(5, 6) },
    ],
    totals: { Login: 18 },
    rowCount: 2,
  })
  expect(urls[0]!.searchParams.get('on')).toBe('properties["country"]')
  expect(await provider.runQuery!({ ...query, limit: 1 })).toMatchObject({ rowCount: 1 })
  expect(urls[1]!.searchParams.get('limit')).toBe('1')
})

it('refuses a query that Mixpanel cannot answer', async () => {
  const provider = await create()
  await expect(provider.runQuery!({ metrics: [], dateRange })).rejects.toThrow('needs metrics')
  const dimensions = ['country', 'plan']
  await expect(provider.runQuery!({ metrics: ['Login'], dimensions, dateRange })).rejects.toThrow(
    'one dimension'
  )
  expect(urls).toEqual([])
})

it('reads a saved report, and makes up no dates for it', async () => {
  const provider = await create()
  expect(await provider.getReport!('12')).toEqual({
    id: '12',
    name: '12',
    query: {
      metrics: ['Login'],
      dateRange: { start: new Date('2026-01-01T00:00:00Z'), end: new Date('2026-01-02T23:59:59Z') },
    },
    result: { rows: [{ metric: 'Login', ...days(7, 8) }], totals: { Login: 15 }, rowCount: 1 },
  })
  expect(await provider.getReport!('13')).toBeNull()
})

it('reads a saved report with breakdowns, one row for each combination', async () => {
  const provider = await create()
  expect(await provider.getReport!('14')).toMatchObject({
    query: { metrics: ['Login'], dimensions: ['country', 'plan'] },
    result: {
      rows: [
        { metric: 'Login', country: '$overall', ...days(8, 10) },
        { metric: 'Login', country: 'DE', plan: 'pro', ...days(1, 2) },
        { metric: 'Login', country: 'DE', plan: 'free', ...days(2, 2) },
        { metric: 'Login', country: 'FR', plan: 'pro', ...days(5, 6) },
      ],
      // Not twice, although the first row is a sum of the others
      totals: { Login: 18 },
      rowCount: 4,
    },
  })
})

describe('with other segments', () => {
  const reading = (body: unknown) =>
    (globalThis.fetch = vi.fn(async () => Response.json(body)) as typeof globalThis.fetch)
  const date_range = { from_date: '2026-01-01', to_date: '2026-01-02' }
  const report = async (headers: string[], series: unknown) => {
    reading({ headers: ['$event', ...headers], date_range, series })
    return (await (
      await create()
    ).getReport!('15'))!
  }

  it('counts the sum of all segments if there are no others', async () => {
    const login = { $overall: days(8, 10) }
    const { result } = await report(['country'], { Login: login, Logout: { DE: days(1, 1) } })
    expect(result.totals).toEqual({ Login: 18, Logout: 2 })
    // And in a deeper level
    const plans = { DE: { $overall: days(1, 2) }, FR: { $overall: days(9, 9), pro: days(4, 4) } }
    expect((await report(['country', 'plan'], { Login: plans })).result.totals).toEqual({
      Login: 11,
    })
  })

  it('keeps the name of the event beside a breakdown by a property named metric', async () => {
    const { query, result } = await report(['metric', 'metric'], {
      Login: { cpu: { idle: days(1, 2) } },
    })
    expect(query.dimensions).toEqual(['metric', 'metric'])
    expect(result).toEqual({
      rows: [
        {
          metric: 'Login',
          'properties.metric': 'cpu',
          'properties.properties.metric': 'idle',
          ...days(1, 2),
        },
      ],
      totals: { Login: 3 },
      rowCount: 1,
    })

    reading({ data: { values: { cpu: days(3, 4), $overall: days(3, 4) } } })
    const provider = await create()
    const query2 = { metrics: ['Login'], dimensions: ['metric'], dateRange }
    expect(await provider.runQuery!(query2)).toMatchObject({
      rows: [
        { metric: 'Login', 'properties.metric': 'cpu' },
        { metric: 'Login', 'properties.metric': '$overall' },
      ],
      totals: { Login: 7 },
    })
  })
})
