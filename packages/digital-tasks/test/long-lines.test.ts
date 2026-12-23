import { expect, it } from 'vitest'
import { expectFast } from '../../digital-workers/test/support/speed.js'
import { parseMarkdown } from '../src/markdown.js'

it.each<[string, (length: number) => string]>([
  ['a heading', (n) => `#${' '.repeat(n)}a\u2028b`],
  ['a task', (n) => `- [ ]${' '.repeat(n)}a\u2028b`],
])('reads many blanks in %s in linear time', async (label, fill) => {
  await expectFast(label, 200_000, fill, parseMarkdown)
})

it('reads a heading of blanks as before', () => {
  expect(parseMarkdown('#  \n# Name').name).toBe('')
})
