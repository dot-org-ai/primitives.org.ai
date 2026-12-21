import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {ownedHeapAliasModel,modelControls} from './owned-heap-alias-model.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const source=readFileSync(new URL('lexical-callable-fixtures/owned-record/aliases/entry.mjs',dir),'utf8')
const entry='./entry.mjs', read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const base=[['allocate','original'],['allocate','independent'],['alias','alias','original'],['alias','second','alias'],
  ['write','original','flag',7],['write','independent','flag',7],['observe','second','flag'],['write','second','flag',11],
  ['observe','original','flag'],['observe','independent','flag'],['observe','alias','flag']]
const variants=[[source,base]]
const patched=source.replace('const second = alias;', 'const second = independent;')
assert.notEqual(patched,source)
variants.push([patched,base.map(op=>op[0]==='alias'&&op[1]==='second'?['alias','second','independent']:op)])
const writeAgain='(function (writer) { writer.flag = 11; })(original);\n'
variants.push(...variants.slice().map(([s,t])=>[
  s.replace('(function (reader)',writeAgain+'(function (reader)'),
  [...t.slice(0,8),['write','original','flag',11],...t.slice(8)]]))
// Normalize the masked variants to report only original/alias output after restoring
// an equal scalar in both graphs; the write targets remain independently observable.
for(const v of variants.slice(2)) {
  v[0]=v[0].replace('observe(independent.flag);','')
  v[1]=v[1].filter(op=>!(op[0]==='observe'&&op[1]==='independent'))
}
const runs=[]
for(const [text,tape] of variants) {
  const ref=ownedHeapAliasModel(tape)
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'aliases'}))
  const m=createLinkedModuleStepper(envelope,read), prefix=[]
  for(let r;(r=m.step());) prefix.push(r)
  const out=m.result()
  assert.deepEqual(out.trace.map(x=>x[1]),ref.trace.slice(0,-1))
  assert.equal(out.output.value,ref.trace.at(-1))
  const ids=new Map()
  for(const [op,name,target] of tape) {
    if(op==='allocate') ids.set(name,ids.size)
    if(op==='alias') ids.set(name,ids.get(target))
  }
  const journal=prefix.flatMap(r=>r.signals.filter(s=>s.kind==='owned-record-write').map(s=>[ids.get(s.cell.slice(entry.length+1)),s.key,s.value.value]))
  assert.deepEqual(journal,ref.journal)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,out)
  runs.push({out,journal,witness})
}
assert.notDeepEqual(runs[0].out.trace,runs[1].out.trace)
assert.deepEqual(runs[2].out.trace,runs[3].out.trace)
assert.equal(runs[2].out.output.value,runs[3].out.output.value)
assert.notDeepEqual(runs[2].journal,runs[3].journal)
assert.throws(()=>replayLinkedModulePrefix(runs[3].witness.envelope,{...runs[3].witness,prefix:runs[2].witness.prefix},read),/prefix mismatch/)
modelControls()
console.log('4 joined alias controls, two identity mutants, real unobservable retarget distinguished by journal/prefix')
