import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {evalReceiverTape,receiverControls} from './reference-receiver-source-model.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const src=f=>readFileSync(new URL('lexical-callable-fixtures/owned-record/method/'+f+'.mjs',dir),'utf8')
const entry='./entry.mjs', read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const main=[['fn','calc','level',0],['fn','replacement',null,0],['object','left'],['object','right'],
  ['prop','left','level',7],['prop','right','level',11],['prop','left','compute','calc'],['prop','right','compute','calc'],
  ['extract','d','left','compute'],['member','left','compute',null,[1,3]],['member','right','compute',null,[1,3]],
  ['bare','d',[3,1]],['prop','left','compute','replacement'],['member','left','compute',null,[1,3]],
  ['bare','d',[3,1]],['member','right','compute',null,[2,3]]]
const fail=[['fn','calc','level',0],['object','owner'],['prop','owner','level',7],['prop','owner','compute','calc'],
  ['extract','d','owner','compute'],['member','owner','compute',null,[1,3]],['bare','d',[3,1]],['bare','d',[1,3]]]
const equal=src('success').replace('owner.level = 11','owner.level = 7')
const syn=main.map((x,i)=>i===5?['prop','right','level',7]:x)
const runs=[]
for(const [text,tape,isFail] of [[src('success'),main,false],[src('failure'),fail,true],[equal,syn,false],
  [equal.replace('observe(left.compute(1, 3))','observe(right.compute(1, 3))'),syn.map((x,i)=>i===9?['member','right','compute',null,[1,3]]:x),false]]) {
  const reference=evalReceiverTape(tape)
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'method'}))
  const m=createLinkedModuleStepper(envelope,read),prefix=[]
  for(let r;(r=m.step());) prefix.push(r)
  const out=m.result()
  assert.deepEqual(out.trace.map(x=>x[1]),reference.publicTrace.slice(0,-1))
  assert.equal(out.output?.value,isFail?undefined:reference.publicTrace.at(-1))
  const signals=prefix.flatMap(x=>x.signals)
  assert.equal(signals.find(s=>s.kind==='owned-method-throw')?.error,isFail?'TypeError':undefined)
  const refs=signals.filter(s=>s.kind==='owned-member-reference')
  const abstract=reference.log.filter(x=>x[0]==='call'&&x[2]!==undefined)
  // Compare equality partitions, not assume representation of target or receiver ids.
  const partition=list=>list.map(x=>list.indexOf(x))
  assert.deepEqual(partition(refs.map(s=>s.receiver)),partition(abstract.map(x=>x[2])))
  assert.deepEqual(partition(refs.map(s=>s.target)),partition(abstract.map(x=>x[1])))
  assert.deepEqual(signals.filter(s=>s.kind==='owned-ordinary-frame'&&s.event[0]==='receiver-read').map(s=>s.event.slice(2)),
    reference.log.filter(x=>x[0]==='this-read').map(x=>x.slice(2)))
  assert.equal(signals.find(s=>s.kind==='owned-method-extract').target,refs[0].target)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,out)
  runs.push({out,refs,witness})
}
assert.deepEqual(runs[2].out,runs[3].out)
assert.notDeepEqual(runs[2].refs,runs[3].refs)
assert.throws(()=>replayLinkedModulePrefix(runs[3].witness.envelope,{...runs[3].witness,prefix:runs[2].witness.prefix},read),/prefix mismatch/)
receiverControls()
console.log('4 linked receiver projections; equal scalar alternate receiver distinguished and cross-prefix refused')
