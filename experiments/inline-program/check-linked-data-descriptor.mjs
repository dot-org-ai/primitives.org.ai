import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {defineData,descriptorControls} from './check-data-descriptor-transition.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const {validateAndApplyOwnedDataDescriptor}=await import(new URL('owned-data-descriptor.mjs',dir))
const source=n=>readFileSync(new URL('lexical-callable-fixtures/owned-record/descriptor/'+n+'.mjs',dir),'utf8')
const entry='./entry.mjs',read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
let rows=0
for(const c of [false,true])for(const w of [false,true])for(const e of [false,true])for(const old of [0,-0,7,NaN,undefined])
for(const u of [{},{value:0},{value:-0},{value:7},{value:8},{value:NaN},{value:undefined},
  {writable:true},{writable:false},{enumerable:true},{enumerable:false},{configurable:true},{configurable:false}]){
  const prior={value:old,writable:w,enumerable:e,configurable:c}
  const expected=defineData(prior,u)
  assert.deepEqual(validateAndApplyOwnedDataDescriptor(prior,u),expected.ok?expected.descriptor:null)
  rows++
}
const inherited=source('delete').replace('delete o.locked;', 'const child = {__proto__:o};\ndelete child.locked;').replace('latest = o.locked','latest = child.locked')
const runs=[]
for(const [text,mode] of [[source('success'),'success'],[source('redefine'),'redefine'],[source('enumerable'),'enumerable'],
  [source('write'),'write'],[source('delete'),'delete'],[inherited,'inherited']]){
  const e=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'descriptor'}))
  const m=createLinkedModuleStepper(e,read),prefix=[]
  for(let r;(r=m.step());)prefix.push(r)
  const out=m.result(),sig=prefix.flatMap(r=>r.signals)
  let last,trace
  if(mode==='success'){last=3;trace=[false,false,false,true,2,true,false,8,true,{kind:'undefined'},10,7]}
  else {last=mode==='inherited'?7:undefined;trace=[7]}
  assert.deepEqual(out.trace.map(([,v])=>v),trace)
  assert.equal(out.output?.value,last)
  const prior=defineData(undefined,{value:7}).descriptor
  assert.deepEqual(m.snapshot().cells.find(c=>c.id===entry+':o').contents.fields[0],
    ['locked',{kind:'number',value:prior.value,attributes:{writable:prior.writable,enumerable:prior.enumerable,configurable:prior.configurable}}])
  if(last===undefined){
    assert.equal(out.status,'SourceThrow')
    const error=sig.find(s=>s.kind==='owned-data-descriptor-error')
    assert.equal(error.error,'TypeError')
    assert.equal(error.reason,mode==='write'?'Owned data property is not writable':mode==='delete'?
      'Owned data property is not configurable':'Owned data descriptor redefinition rejected')
  }
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,read).result,out)
  runs.push({out,witness})
}
assert.deepEqual(runs[1].out,runs[2].out)
// Distinct denied Define requests have the same projected prefix, which is
// intentionally not proof of exact source provenance; strict Set gives a
// discriminating reason and its projected prefix must not substitute.
assert.deepEqual(runs[1].witness.prefix,runs[2].witness.prefix)
assert.deepEqual(replayLinkedModulePrefix(runs[2].witness.envelope,{...runs[2].witness,prefix:runs[1].witness.prefix},read).result,runs[2].out)
assert.throws(()=>replayLinkedModulePrefix(runs[2].witness.envelope,{...runs[2].witness,prefix:runs[3].witness.prefix},read),/prefix mismatch/)
console.log(rows+' direct data descriptor rows, '+descriptorControls()+' native controls, 6 real linked cases')
