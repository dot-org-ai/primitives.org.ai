import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { expectFast } from './support/speed.js'

const LENGTH = 160_000
const fill = (length: number) => 'a'.repeat(length)

/** Processor time in microseconds. Only `work()` takes some, so a busy machine changes nothing. */
let used: number
const work = (ms: number) => void (used += ms * 1000)

beforeEach(() => {
  used = 0
  vi.spyOn(process, 'cpuUsage').mockImplementation((start) => ({
    user: used - (start?.user ?? 0),
    system: 0,
  }))
})
afterEach(() => vi.restoreAllMocks())

it('notices time that grows with the square of the length, also under the limit', async () => {
  const quadratic = (text: string) => work(400 * (text.length / LENGTH) ** 2)
  await expect(expectFast('square', LENGTH, fill, quadratic)).rejects.toThrow(/square: 400 ms/)
})

it('accepts time that grows with the length, also if a long text takes twice as long', async () => {
  await expectFast('line', LENGTH, fill, (text) => work(400 * (text.length / LENGTH)))
  await expectFast('cache', LENGTH, fill, ({ length }) =>
    work((length === LENGTH ? 800 : 400) * (length / LENGTH))
  )
})

it('refuses any time over the limit', async () => {
  const slow = (text: string) => work(11_000 * (text.length / LENGTH))
  await expect(expectFast('slow', LENGTH, fill, slow)).rejects.toThrow('slow')
})
