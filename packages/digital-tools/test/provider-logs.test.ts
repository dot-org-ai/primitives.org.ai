import { configureLogger, resetLogger } from 'ai-functions'
import { afterEach, expect, it, vi } from 'vitest'
import { createHubSpotProvider } from '../src/providers/crm/hubspot.js'
import { createMixpanelProvider } from '../src/providers/analytics/mixpanel.js'

afterEach(() => {
  resetLogger()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('gives the whole error of a request to the logger of the host', async () => {
  const failure = Object.assign(new Error('offline'), { config: { headers: {} } })
  vi.stubGlobal('fetch', () => Promise.reject(failure))
  const error = vi.fn()
  configureLogger({ error })
  const provider = createMixpanelProvider({})
  await provider.initialize({ projectToken: 'test' })
  expect(await provider.track('event', {})).toBe(false)
  expect(error).toHaveBeenCalledWith('Mixpanel track error:', failure)
  expect(error.mock.calls[0]![1]).toBe(failure)
})

it('prints what was thrown without the request in it, if it is no error', async () => {
  const thrown = { message: 'offline', config: { headers: { key: 'secret-value' } } }
  const deal = { id: '1', properties: {}, createdAt: '2026-01-01', updatedAt: '2026-01-01' }
  const fetch = vi.fn(async (): Promise<Response> => {
    throw thrown
  })
  vi.stubGlobal('fetch', fetch)
  const spies = (['warn', 'error'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => {})
  )

  const mixpanel = createMixpanelProvider({})
  await mixpanel.initialize({ projectToken: 'test' })
  await mixpanel.track('event', {})
  const hubspot = createHubSpotProvider({})
  await hubspot.initialize({ accessToken: 'test' })
  fetch.mockResolvedValueOnce(Response.json(deal))
  await expect(
    hubspot.createDeal({ name: 'Deal', stage: 'new', contactId: '1', companyId: '2' })
  ).rejects.toThrow(/^(?!.*secret-value).*offline/)

  const calls = spies.flatMap((spy) => spy.mock.calls)
  expect(calls).toHaveLength(1)
  for (const [, error] of calls) {
    expect(error).toMatchObject({ message: 'offline', cause: { message: 'offline' } })
    expect((error as Error).cause).not.toHaveProperty('config')
  }
})
