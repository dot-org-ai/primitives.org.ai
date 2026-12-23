import { expect, it, vi } from 'vitest'
import { warnOfFallback } from '../src/fallback.js'

it.each([
  ['an error', new Error('no key'), 'no key'],
  ['nothing', null, 'null'],
  ['what has no text', Object.create(null), 'an error that cannot be shown'],
])('warns of %s, and never throws', (_, error, reason) => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  warnOfFallback(error)
  expect(warn.mock.calls).toEqual([[`[ai-props] The fallback is used: ${reason}`]])
  warn.mockRestore()
})
