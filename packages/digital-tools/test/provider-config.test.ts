import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as providers from '../src/providers/index.js'
import type { BaseProvider, ProviderConfig, ProviderInfo } from '../src/providers/index.js'

const send = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({}))
beforeEach(() => {
  send.mockClear()
  vi.stubGlobal('fetch', send)
})
afterEach(() => vi.unstubAllGlobals())

type Factory = (config: ProviderConfig) => BaseProvider

/** Every factory whose provider needs a setting, with a value for each one it needs */
const factories = Object.entries(providers)
  .filter(([name]) => /^create\w+Provider$/.test(name))
  .map(([name, create]) => {
    const info: ProviderInfo = (create as Factory)({}).info
    const keys = [...info.requiredConfig]
    // Zendesk needs one of two kinds of credentials, so `requiredConfig` cannot name them
    if (info.id === 'support.zendesk') keys.push('accessToken')
    const config = Object.fromEntries(keys.map((key) => [key, `test-${key}`]))
    return { name, create: create as Factory, config }
  })
  .filter(({ config }) => Object.keys(config).length > 0)

it('covers the factories', () => {
  expect(factories.length).toBeGreaterThan(20)
})

describe.each(factories)('$name', ({ create, config }) => {
  it('uses the config of the factory', async () => {
    await expect(create({}).initialize({})).rejects.toThrow()
    await create(config).initialize({})
  })
})

describe('the config of initialize()', () => {
  const authorization = () =>
    new Headers(send.mock.lastCall![1]!.headers as HeadersInit).get('authorization')

  it('comes before that of the factory', async () => {
    const provider = providers.createGoogleCalendarProvider({
      accessToken: 'test-old',
      calendarId: 'team',
    })
    await provider.initialize({ accessToken: 'test-new' })
    await provider.deleteEvent('', 'e')
    expect(authorization()).toBe('Bearer test-new')
    expect(send.mock.lastCall![0]).toContain('/calendars/team/')
  })

  it.each([
    [{ accessToken: 'test-old' }, { botToken: 'test-new' }, 'test-new'],
    [{ botToken: 'test-old' }, { accessToken: 'test-new' }, 'test-new'],
    [{ accessToken: 'test-old' }, {}, 'test-old'],
    [{ botToken: 'test-old' }, { accessToken: '' }, 'test-old'],
  ])('comes first in Slack, whichever token it is: %j, %j', async (config, given, token) => {
    const provider = providers.createSlackProvider(config)
    await provider.initialize(given)
    await provider.healthCheck()
    expect(authorization()).toBe(`Bearer ${token}`)
  })

  it('does not unset one with undefined', async () => {
    const provider = providers.createGoogleCalendarProvider({ accessToken: 'test-old' })
    await provider.initialize({ accessToken: undefined })
    await provider.deleteEvent('', 'e')
    expect(authorization()).toBe('Bearer test-old')
  })
})
