import { expect, it } from 'vitest'
import { expectFast } from './support/speed.js'

const fill = (length: number) => 'a'.repeat(length)

it('notices time that grows with the square of the length, also under the limit', async () => {
  // About 1 second for the whole text
  const start = Date.now()
  let size = 1_000
  const quadratic = (text: string) => {
    let sum = 0
    for (let i = 0; i < text.length; i++) for (let j = 0; j < text.length; j++) sum += i ^ j
    return sum
  }
  while (Date.now() - start < 300) quadratic(fill((size *= 2)))
  await expect(expectFast('square', size * 2, fill, quadratic)).rejects.toThrow(/square: \d+ ms/)
})
