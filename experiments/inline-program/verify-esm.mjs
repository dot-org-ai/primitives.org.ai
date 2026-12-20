import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { admitEsm, esmFormat } from './esm-profile.mjs'

const runtime = process.argv[2]
if (!runtime) throw Error('Usage: bun verify-esm.mjs /path/to/portable-esm.mjs')
const { runLinkedFixture, lowerLinkedFixture } = await import(pathToFileURL(resolve(runtime)))

let shapes = 0
for (let length = 1; length <= 16; length++) {
  for (let mask = 0; mask < (1 << length); mask++) {
    const steps = []
    const expected = []
    let writesBeforeRead = 0
    let remaining = mask
    for (let i = 0; i < length; i++, remaining >>= 1) {
      if (remaining & 1) {
        writesBeforeRead = i + 1
        steps.push(['write', i + 1])
      } else {
        expected.push(writesBeforeRead)
        steps.push(['read'])
      }
    }
    const seen = []
    runLinkedFixture(admitEsm({ format: esmFormat, initial: 0, steps }), (value) => seen.push(value))
    assert.deepEqual(seen, expected)
    shapes++
  }
}
assert.equal(shapes, 131070)

const provider = 'export let count = 1; export function set(n) { count = n; }'
const consumer = "import { count as value, set as mutate } from './state.js'; export function run() { observe(value); }"
for (const invalid of [
  consumer.replace('count as value', 'count as value, count as value'),
  consumer.replace('observe(value);', 'observe(value); value = 0;'),
  consumer.replace('observe(value);', 'observe(value); throw value;'),
  consumer.replace('observe(value);', 'observe(value); mutate(10000);'),
  consumer.replace('./state.js', './entry.js'),
  "import './state.js'; " + consumer,
]) {
  assert.throws(() => lowerLinkedFixture({ './state.js': provider, './entry.js': invalid }))
}
for (const invalid of [
  [['read'], ['write', 10000]],
  [['read'], ['other']],
  [['read'], ['write', -1]],
  Array.from({ length: 17 }, () => ['read']),
]) {
  let observations = 0
  assert.throws(() => runLinkedFixture(admitEsm({ format: esmFormat, initial: 0, steps: invalid }),
    () => { observations++ }))
  assert.equal(observations, 0)
}
console.log(`${shapes} closed-profile read/write shapes; 6 source and 4 plan rejection controls passed`)
