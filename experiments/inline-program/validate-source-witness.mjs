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
  const provider = /^export let count = (0|[1-9][0-9]{0,3}); export function set\(n\) \{ count = n; \}$/.exec(sources['./state.js'])
  const entry = /^import \{ count as value, set as mutate \} from '\.\/state\.js'; export function run\(\) \{ (.*) \}$/.exec(sources['./entry.js'])
  assert(provider && entry, 'unsupported canonical source')
  const statements = entry[1].split(' ')
  const steps = statements.map((step) => {
    if (step === 'observe(value);') return ['read']
    const write = /^mutate\((0|[1-9][0-9]{0,3})\);$/.exec(step)
    assert(write, 'outside witness statement grammar')
    return ['write', Number(write[1])]
  })
  assert.deepEqual(admitEsm(artifact), { format: esmFormat, initial: Number(provider[1]), steps })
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
console.log('Independently validated canonical fixture source-to-IR; three mismatched or unsupported witnesses rejected')
