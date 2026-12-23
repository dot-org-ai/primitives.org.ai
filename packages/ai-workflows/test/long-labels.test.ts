import { expect, it } from 'vitest'
import { expectFast } from '../../digital-workers/test/support/speed.js'
import { fromMermaid } from '../src/state-machine/mermaid-parser.js'

const machine = (label: string) => `stateDiagram-v2\n[*] --> a\na --> b : ${label}`

it.each<[string, (length: number) => string]>([
  ['brackets', (n) => '['.repeat(n)],
  ['blanks', (n) => `a${' '.repeat(n)}b`],
])('reads a label with many %s in linear time', async (label, fill) => {
  await expectFast(label, 200_000, (n) => machine(fill(n)), fromMermaid)
})

it('reads the guard from the last brackets of a label', () => {
  expect(JSON.stringify(fromMermaid(machine('GO [x] [isReady]')))).toContain('"GO [x]"')
})
