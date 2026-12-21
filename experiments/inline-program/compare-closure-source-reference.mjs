import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { interpret, programs, cases } from './closure-source-reference.mjs'
import {parseClosureSource} from './closure-source-parser.mjs'

const repo = resolve(process.argv[2] ?? '')
const root = join(repo, 'experiments/durable-follow-up')
const load = filename => import(pathToFileURL(join(root, filename)).href)
const { compileNamespaceSourceMapping, verifyNamespaceSourceMapping } = await load('linked-source-manifest.mjs')
const { createLinkedModuleStepper } = await load('linked-module-envelope.mjs')
const entry = './entry.mjs', owner = './producer.mjs'
let comparisons = 0
for (const [name, mode, values, rejectSites] of cases) {
  const fixture = join(root, 'lexical-callable-fixtures', name)
  const sources = Object.fromEntries(['entry', 'producer', 'barrel', 'side']
    .map(file => ['./' + file + '.mjs', readFileSync(join(fixture, file + '.mjs'), 'utf8')]))
  const paired = compileNamespaceSourceMapping(sources, entry)
  const { envelope } = paired
  const fixtureReplies = values.map((value, i) => ({
    owner, site: i + 1, occurrence: i + 1, fulfilled: !rejectSites.includes(i + 1), value,
  }))
  const parsed=parseClosureSource(sources[owner])
  const source = interpret(parsed.body, fixtureReplies,'',{...parsed,markers:[parsed.initial,3]})
  assert.deepEqual(source,interpret(programs[name],fixtureReplies))
  const machine = createLinkedModuleStepper(envelope, {
    exportRead: { module: entry, export: 'latest', type: 'number', cell: entry + ':latest' }, fixtureReplies,
  })
  const {events: _modelEvents, ...projected}=source
  const requests = [], checkpoints = [], observed = []
  for (let k = 0; k < 32; k++) {
    const record = machine.step()
    if (!record) break
    assert(k < 31, 'Fixture exceeded harness budget')
    if (record.job.kind === 'deliver-namespace-fixture') {
      requests.push(record.job.site)
      checkpoints.push([...observed])
    }
    for (const signal of record.signals) if (signal.kind === 'observe') observed.push(signal.value.value)
  }
  const result = machine.result()
  const completion = result.output ? { kind: 'return', value: result.output.value } :
    { kind: 'throw', origin: result.completion.kind === 'fixture-rejection' ? 'fixture' : 'source',
      site: result.completion.site ?? result.completion.origin?.site, value: result.completion.value }
  assert.deepEqual({ requests, checkpoints, observed, completion, output: result.output?.value }, projected, name + '/' + mode)
  const native = JSON.parse(execFileSync('node', ['--max-old-space-size=32', join(fixture, 'native.mjs'), mode],
    { timeout: 2000, maxBuffer: 8192, env: { PATH: process.env.PATH } }))
  assert.deepEqual(native, { awaits: source.requests.length, trace: source.observed, checkpoints: source.checkpoints,
    ...(source.output === undefined ? { reason: source.completion.value } : { latest: source.output }) })
  if(name==='handler-composition'&&mode==='throw'){
    const previous=sources[owner]
    assert.equal(previous.split('next + outer + 1').length,2)
    const drifted={...sources,[owner]:previous.replace('next + outer + 1','next + outer + 2')}
    const changed=parseClosureSource(drifted[owner])
    assert.equal(interpret(changed.body,fixtureReplies,'',changed).output,7)
    const fresh=compileNamespaceSourceMapping(drifted,entry)
    assert.notDeepEqual(fresh.envelope,envelope)
    const newRunner=createLinkedModuleStepper(fresh.envelope,{
      exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'},fixtureReplies,
    })
    for(let i=0;i<32&&newRunner.step();i++)assert(i<31)
    assert.equal(newRunner.result().output.value,7)
    assert.throws(()=>verifyNamespaceSourceMapping(drifted,entry,paired))
    const malformed=previous.replace('next + outer + 1','next + outer + ;')
    assert.throws(()=>parseClosureSource(malformed),/Outside bounded closure source/)
    assert.throws(()=>compileNamespaceSourceMapping({...sources,[owner]:malformed},entry))
    assert.throws(()=>parseClosureSource(previous+'\nobserve(1)'),/Outside bounded closure source/)
  }
  comparisons++
}
const events = values => values.map((value, i) => ({ site: i + 1, occurrence: i + 1, fulfilled: true, value }))
const bothCleanups = events([4, 5, 2]), caughtFixture = events([7, 2])
caughtFixture[0].fulfilled = false
assert.throws(() => interpret(programs['handler-composition'], bothCleanups, 'skip-abrupt-cleanup'), /Unconsumed/)
assert.throws(() => interpret(programs['legacy-graph'], caughtFixture, 'skip-fixture-catch'), /Unconsumed/)
assert.equal(interpret(programs['handler-composition'], bothCleanups, 'keep-earlier-return').output, 8)
assert.equal(interpret(programs['handler-composition'], bothCleanups).output, 6)
console.log(`${comparisons} source/reference/native comparisons, 3 deliberate source-rule mutants detected`)
