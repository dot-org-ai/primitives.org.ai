import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {sourceFrameEvaluator,frameControls} from './callable-frame-source-model.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const source=readFileSync(new URL('lexical-callable-fixtures/owned-record/ordinary/entry.mjs',dir),'utf8')
const entry='./entry.mjs', read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const make=(id)=>({id,formals:['a','b'],parent:[],body:['select',['lt',['name','a'],['name','b']],
  ['add',['add',['name','a'],['name','b']],['field',id,'offset']],['name','a']]})
const standard=[['call','gain',[3,1]],['own','gain','offset',7],['own','other','offset',11],['call','gain',[1,3]],
  ['call','other',[1,3]],['own','gain','offset',13],['call','gain',[2,3]]]
const equal=source.replace('g.offset = 11','g.offset = 7')
const equalTape=standard.map(op=>op[0]==='own'&&op[1]==='other'?[...op.slice(0,3),7]:op)
const equivalent=equal.replace('observe(alias(1, 3))','observe(other(1, 3))')
const equivalentTape=equalTape.map((op,i)=>i===3?['call','other',[1,3]]:op)
const results=[]
for(const [text,tape] of [[source,standard],[equal,equalTape],[equivalent,equivalentTape]]) {
  const reference=sourceFrameEvaluator([],['gain','other'].map(make),tape)
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'ordinary'}))
  const m=createLinkedModuleStepper(envelope,read),prefix=[]
  for(let r;(r=m.step());) prefix.push(r)
  const out=m.result()
  assert.deepEqual(out.trace.map(x=>x[1]),reference.returned.slice(0,-1))
  assert.equal(out.output.value,reference.returned.at(-1))
  const frames=prefix.flatMap(x=>x.signals).filter(s=>s.kind==='owned-ordinary-frame').map(s=>s.event)
  const owned=frames.filter(x=>x[0]==='owned-read')
  assert.deepEqual(owned, reference.log.filter(x=>x[0]==='owned-read').map(([op,id,k,v])=>[op,entry+':'+id,k,v]))
  const calls=prefix.flatMap(x=>x.signals).filter(s=>s.kind==='owned-call')
  assert.deepEqual(calls.map(s=>s.argument),reference.log.filter(x=>x[0]==='call').map(x=>x.slice(2)))
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,out)
  results.push({out,owned,witness})
}
assert.deepEqual(results[1].out,results[2].out)
assert.notDeepEqual(results[1].owned,results[2].owned)
assert.throws(()=>replayLinkedModulePrefix(results[2].witness.envelope,{...results[2].witness,prefix:results[1].witness.prefix},read),/prefix mismatch/)
frameControls()
console.log('3 live frame/provenance projections; independent live-parent and evaluation-order controls')
