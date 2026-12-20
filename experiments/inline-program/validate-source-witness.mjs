import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { admitEsm, esmFormat } from './esm-profile.mjs'

// Independent restricted textual recognizer. Deliberately accepts only a
// canonical fixture grammar, not arbitrary ECMAScript or TS ASTs. No source
// evaluation and no dependence on the candidate's parser or source spans.
export function validateSourceWitness(sources, artifact) {
  assert.deepEqual(Object.keys(sources).sort(), ['./entry.js', './state.js'])
  const text = Object.values(sources)
  assert(text.every((value) => typeof value === 'string' && value.length <= 2048))
  const provider = /^export let (?<cell>[a-z]+) = (?<initial>0|[1-9][0-9]{0,3}); export function (?<setter>[a-z]+)\((?<arg>[a-z]+)\) \{ (?<lhs>[a-z]+) = (?<rhs>[a-z]+); \}$/.exec(sources['./state.js'])?.groups
  const entry = /^import \{ (?<firstExport>[a-z]+) as (?<firstAlias>[a-z]+), (?<secondExport>[a-z]+) as (?<secondAlias>[a-z]+) \} from '\.\/state\.js'; export function run\(\) \{ (?<statements>.*) \}$/.exec(sources['./entry.js'])?.groups
  assert(provider && entry, 'unsupported canonical source')
  const identifiers = new Set(['count', 'set', 'n', 'value', 'mutate'])
  const { cell, setter, arg, lhs, rhs } = provider
  assert([cell, setter, arg].every((n) => identifiers.has(n)) &&
    cell !== setter && arg !== cell && lhs === cell && rhs === arg, 'invalid binding or setter')
  const aliases = new Map([[entry.firstExport, entry.firstAlias], [entry.secondExport, entry.secondAlias]])
  const cellAlias = aliases.get(cell), setterAlias = aliases.get(setter)
  assert(identifiers.has(cellAlias) && identifiers.has(setterAlias) && cellAlias !== setterAlias,
    'unresolved or conflicting imports')
  const steps = entry.statements.split(' ').map((step) => {
    if (step === 'observe(' + cellAlias + ');') return ['read']
    const write = /^(?<target>[a-z]+)\((?<value>0|[1-9][0-9]{0,3})\);$/.exec(step)?.groups
    assert(write && write.target === setterAlias, 'outside witness statement grammar')
    return ['write', Number(write.value)]
  })
  assert.deepEqual(admitEsm(artifact), { format: esmFormat, initial: Number(provider.initial), steps })
}

const modulePath = process.argv[2]
if (!modulePath) throw Error('Usage: bun validate-source-witness.mjs /path/to/portable-esm.mjs')
const { lowerLinkedFixture } = await import(pathToFileURL(resolve(modulePath)))
const samples = {
  './state.js': 'export let count = 1; export function set(n) { count = n; }',
  './entry.js': "import { count as value, set as mutate } from './state.js'; export function run() { observe(value); mutate(7); observe(value); mutate(0); observe(value); }",
}
const plan = lowerLinkedFixture(samples)
validateSourceWitness(samples, plan)
const reordered = { ...plan, steps: [plan.steps[1], plan.steps[0], ...plan.steps.slice(2)] }
assert.throws(() => validateSourceWitness(samples, reordered))
assert.throws(() => validateSourceWitness({ ...samples, './state.js': samples['./state.js'].replace('count = 1', 'count = 2') }, plan))
assert.throws(() => validateSourceWitness({ ...samples, './entry.js': samples['./entry.js'].replace('observe(value)', 'observe(0)') }, plan))
// Vary exported binding names, local aliases, import order, initial value,
// write payload, and ordered statement shape without asking the compiler for
// the oracle. This demonstrates the checker is not a one-artifact whitelist.
let witnessed = 0
for (const [cell, setter, arg] of [['count', 'set', 'n'], ['n', 'count', 'set'], ['set', 'n', 'count']]) {
  for (const [alias, invoke] of [['value', 'mutate'], ['mutate', 'value']]) {
    for (const swap of [false, true]) {
      const imports = [cell + ' as ' + alias, setter + ' as ' + invoke]
      if (swap) imports.reverse()
      for (const [initial, next, shape] of [
        [0, 1, ['read', 'write', 'read']],
        [7, 0, ['write', 'read', 'write']],
        [9999, 118, ['read', 'read', 'write', 'read']],
      ]) {
        const cases = {
          './state.js': 'export let ' + cell + ' = ' + initial + '; export function ' + setter + '(' + arg + ') { ' + cell + ' = ' + arg + '; }',
          './entry.js': "import { " + imports.join(', ') + " } from './state.js'; export function run() { " +
            shape.map((op) => op === 'read' ? 'observe(' + alias + ');' : invoke + '(' + next + ');').join(' ') + ' }',
        }
        validateSourceWitness(cases, lowerLinkedFixture(cases))
        witnessed++
      }
    }
  }
}
assert.equal(witnessed, 36)
const incorrectAlias = { ...samples, './entry.js': samples['./entry.js'].replace('count as value, set as mutate', 'count as mutate, set as value') }
assert.throws(() => validateSourceWitness(incorrectAlias, plan))
console.log('36 parameterized source-to-IR witnesses, baseline and four mismatch controls passed')
