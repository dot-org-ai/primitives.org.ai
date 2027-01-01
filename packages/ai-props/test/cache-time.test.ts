/** Which of configureAIProps(), configureCache() and resetConfig() decides how long the cache keeps props */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  clearCache,
  configureAIProps,
  configureCache,
  DEFAULT_CACHE_TTL,
  getDefaultCache,
  resetConfig,
} from '../src/index.js'

beforeEach(() => {
  vi.useFakeTimers()
  configureCache(DEFAULT_CACHE_TTL)
  resetConfig()
})
afterEach(() => {
  configureCache(DEFAULT_CACHE_TTL)
  resetConfig()
  vi.useRealTimers()
})

const keepsFor = (time: number) => {
  clearCache()
  getDefaultCache().set('key', { a: 1 })
  vi.advanceTimersByTime(time - 1)
  const before = getDefaultCache().get('key') !== undefined
  vi.advanceTimersByTime(2)
  return before && getDefaultCache().get('key') === undefined
}

it('resets the time of configureAIProps()', () => {
  configureAIProps({ cacheTTL: 10 })
  expect(keepsFor(10)).toBe(true)
  resetConfig()
  expect(keepsFor(DEFAULT_CACHE_TTL)).toBe(true)
})

it('keeps the time of a later configureCache()', () => {
  configureAIProps({ cacheTTL: 10 })
  configureCache(20)
  resetConfig()
  expect(keepsFor(20)).toBe(true)
})

it('keeps the time of configureCache() if configureAIProps() set none', () => {
  configureCache(20)
  configureAIProps({ model: 'opus', cacheTTL: undefined })
  resetConfig()
  expect(keepsFor(20)).toBe(true)
})
