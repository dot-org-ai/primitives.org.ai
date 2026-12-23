import { expect, it } from 'vitest'
import { expectFast } from './support/speed.js'

const fill = (length: number) => 'a'.repeat(length)

/** How often the innermost line of a loop runs in 25 ms on this machine */
function pace(): number {
  let sum = 0
  let rounds = 0
  for (const end = performance.now() + 100; performance.now() < end; rounds++)
    for (let i = 0; i < 1000; i++) sum += i ^ rounds
  return (rounds * 1000) / 4 + (sum & 0)
}

const work = (steps: number) => {
  let sum = 0
  for (let i = 0; i < steps; i++) sum += i ^ (i >> 1)
  return sum
}

it('notices time that grows with the square of the length, also under the limit', async () => {
  // 0.4 seconds for the whole text
  const length = 160_000
  const each = (pace() * 16) / length ** 2
  const quadratic = (text: string) => work(text.length ** 2 * each)
  await expect(expectFast('square', length, fill, quadratic)).rejects.toThrow(/square: [\d.]+ ms/)
})

it('accepts time that grows with the length', async () => {
  const each = (pace() * 16) / 160_000
  await expectFast('line', 160_000, fill, (text) => work(text.length * each))
})
