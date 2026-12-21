import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {callableRecordModel,callableControls} from './owned-callable-record-model.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const source=readFileSync(new URL('lexical-callable-fixtures/owned-record/callable/entry.mjs',dir),'utf8')
const entry='./entry.mjs', read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const core=[['make','run',0,null],['call','run',4],['alias','alias','run'],['write','alias','level',7],
  ['read','run','level'],['call','alias',9],['write','run','level',11],['read','alias','level'],['call','alias',12]]
const two=source+'\nfunction peer(n) { return n; }\n'
const results=[]
for(const [text,tape] of [[source,core],[two,[['make','peer',0,null],...core]],
  [two.replace('alias(9)','peer(9)'),[['make','peer',0,null],...core.map(x=>x[0]==='call'&&x[2]===9?['call','peer',9]:x)]]]) {
  const reference=callableRecordModel(tape)
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'callable'}))
  const m=createLinkedModuleStepper(envelope,read), prefix=[]
  assert.equal(m.snapshot().cells.find(r=>r.id===entry+':run').contents.kind,'owned-callable-record')
  for(let r;(r=m.step());) prefix.push(r)
  const out=m.result()
  assert.deepEqual(out.trace.map(x=>x[1]),reference.trace.slice(0,-1))
  assert.equal(out.output.value,reference.trace.at(-1))
  const names=new Map()
  for(const [op,id,v] of tape){
    if(op==='make') names.set(id,names.size)
    if(op==='alias') names.set(id,names.get(v))
  }
  const modeled=reference.journal.filter(x=>x[0]!=='read').map(([op,id,a,b,c])=>op==='call'?[op,id,a,c]:[op,id,a,b])
  const signals=prefix.flatMap(x=>x.signals).filter(s=>s.kind==='owned-record-write'||s.kind==='owned-call')
  const observed=signals.map(s=>s.kind==='owned-call'?
    ['call',names.get(s.cell.slice(entry.length+1)),s.argument,s.result]:
    ['write',names.get(s.cell.slice(entry.length+1)),s.key,s.value.value])
  assert.deepEqual(observed,modeled)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,out)
  results.push({out,observed,witness})
}
assert.deepEqual(results[1].out,results[2].out)
assert.notDeepEqual(results[1].observed,results[2].observed)
assert.throws(()=>replayLinkedModulePrefix(results[2].witness.envelope,{...results[2].witness,prefix:results[1].witness.prefix},read),/prefix mismatch/)
callableControls()
console.log('3 exact linked identity/journal projections, 3 native model controls, 2 mutants and 1 substituted-prefix refusal')
