import { configureLogger, resetLogger } from 'ai-functions'
import { afterEach, expect, it, vi } from 'vitest'
import { createMixpanelProvider } from '../src/providers/analytics/mixpanel.js'

afterEach(() => {
  resetLogger()
  vi.unstubAllGlobals()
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
