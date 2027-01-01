import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const { answer } = vi.hoisted(() => ({ answer: vi.fn(async () => ({ object: { title: 'A' } })) }))
vi.mock('ai-functions', async (original) => ({
  ...(await original<object>()),
  generateObject: answer,
}))
vi.mock('ai-functions/generate', async (original) => ({
  ...(await original<object>()),
  generateObject: answer,
}))

import { clearCache, configureCache } from '../src/cache.js'
import { configureAIProps, generateProps, resetConfig } from '../src/generate.js'

const MINUTE = 60_000
const ask = async () => (await generateProps({ schema: { title: 'Title' } })).cached

beforeEach(() => {
  vi.useFakeTimers()
  answer.mockClear()
  resetConfig()
  configureCache(5 * MINUTE)
})

afterEach(() => {
  vi.useRealTimers()
  resetConfig()
  clearCache()
})

it('keeps props for the configured cacheTTL', async () => {
  configureAIProps({ cacheTTL: 1000 })
  await ask()
  vi.advanceTimersByTime(900)
  expect(await ask()).toBe(true)
  vi.advanceTimersByTime(200)
  expect(await ask()).toBe(false)
})

it('can keep props for longer than the default', async () => {
  configureAIProps({ cacheTTL: 60 * MINUTE })
  await ask()
  vi.advanceTimersByTime(30 * MINUTE)
  expect(await ask()).toBe(true)
})

it('also counts for the props that the cache has already', async () => {
  await ask()
  configureAIProps({ cacheTTL: 1000 })
  expect(await ask()).toBe(true)
  vi.advanceTimersByTime(1100)
  expect(await ask()).toBe(false)
})

it('goes back to the default with resetConfig()', async () => {
  configureAIProps({ cacheTTL: 1000 })
  resetConfig()
  await ask()
  vi.advanceTimersByTime(4 * MINUTE)
  expect(await ask()).toBe(true)
})

it.each([{ cacheTTL: undefined }, { model: 'opus' }])(
  'leaves the time of configureCache() alone with %o',
  async (config) => {
    configureCache(1000)
    configureAIProps(config)
    await ask()
    vi.advanceTimersByTime(1100)
    expect(await ask()).toBe(false)
  }
)
