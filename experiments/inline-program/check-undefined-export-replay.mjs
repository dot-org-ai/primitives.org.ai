import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = resolve(process.argv[2], 'experiments/durable-follow-up')
const load = name => import(pathToFileURL(resolve(dir, name)))
const { compileNamespaceSourceMapping } = await load('linked-source-manifest.mjs')
const { createLinkedModuleStepper, replayLinkedModulePrefix, linkedReplayWitnessFormat } = await load('linked-module-envelope.mjs')
const entry = './entry.mjs', cell = entry + ':latest'
const sources = Object.fromEntries(['entry', 'side'].map(name => ['./' + name + '.mjs',
  readFileSync(resolve(dir, 'lexical-callable-fixtures/undefined-result', name + '.mjs'), 'utf8')]))
const { envelope } = compileNamespaceSourceMapping(sources,entry)
const options = {exportRead:{module:entry,export:'latest',cell,type:'undefined'}}
const locate = snapshot => snapshot.cells.find(item => item.id === cell)
const machine = createLinkedModuleStepper(envelope,options)
const pending = locate(machine.snapshot()).contents
const prefix = []
for (let step; (step=machine.step());) prefix.push(step)
const witness = {format:linkedReplayWitnessFormat,envelope,prefix}
assert.deepEqual(locate(prefix.at(-1).after).contents,{kind:'undefined'})
assert.deepEqual(replayLinkedModulePrefix(envelope,witness,options).result,machine.result())
for (const alter of [
  target => {delete target.contents},
  target => {target.contents=structuredClone(pending)},
  target => {target.contents={kind:'null',value:null}},
]) {
  const wrong = structuredClone(witness)
  alter(locate(wrong.prefix.at(-1).after))
  assert.throws(() => replayLinkedModulePrefix(envelope,wrong,options))
}
const shadowed = {...sources,[entry]:sources[entry].replace("import './side.mjs'","import './side.mjs'\nconst undefined = 0")}
assert.throws(() => compileNamespaceSourceMapping(shadowed, entry), /unshadowed undefined/)
console.log('Replay rejects deleted ready-cell contents, genuine initial state, and explicit null')
