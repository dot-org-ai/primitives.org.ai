import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {arrayControls,sourceShrink} from './check-array-length-source-model.mjs'
const base=w=>pathToFileURL(resolve(w,'experiments/durable-follow-up')+'/')
const dir=base(process.argv[2]), valuesDir=base(process.argv[3])
const {reduceOwnedArrayLength}=await import(new URL('owned-array-length.mjs',dir))
const {runProtectedArrayLength}=await import(new URL('portable-array-spread.mjs',valuesDir))
let core=0,values=0
const length=4
for(let code=0;code<3**length;code++){
  const indices=[];let c=code
  for(let i=0;i<length;i++){const k=c%3;c=Math.floor(c/3);if(k>0)indices.push({i,configurable:k===1})}
  for(let requested=0;requested<=5;requested++)for(const requestWritable of [undefined,false,true])
  for(const writable of [false,true]){
    const expected=sourceShrink({length,writable,requested,requestWritable,indices})
    const initial={value:length,writable,enumerable:false,configurable:false}
    const update={value:requested,...(requestWritable===undefined?{}:{writable:requestWritable})}
    const target=reduceOwnedArrayLength(initial,update,i=>indices.find(x=>x.i===i))
    assert.deepEqual(target,{ok:expected.ok,descriptor:{...initial,value:expected.length,writable:expected.writable},
      deleted:expected.trace.filter(x=>x[0]==='deleted').map(x=>x[1])})
    core++
  }
}
for(const reflect of [false,true])for(const requestedWritable of [false,true])
for(let requested=0;requested<=4;requested++)for(let after=0;after<=4;after++){
  const artifact={format:'portable-protected-array-length/1',a:10,b:11,c:12,d:13,reflectLength:requested,objectLength:requested,after}
  const indices=[0,1,2,3].map(i=>({i,configurable:i!==1}))
  const initial=sourceShrink({length:4,writable:true,requested,requestWritable:requestedWritable,indices})
  // The second stage is strict assignment, not DefineOwnProperty. Read-only
  // same-length assignment still rejects, unlike an identical descriptor definition.
  const next=initial.writable?sourceShrink({length:initial.length,writable:true,requested:after,requestWritable:true,
    indices:indices.filter(x=>initial.live.includes(x.i))}):{...initial,ok:false}
  const expected=[reflect?initial.ok:null,!reflect&&!initial.ok,[initial.length,...[1,2,3].map(i=>initial.live.includes(i)),initial.writable],
    !next.ok,next.length,next.live.includes(2),11]
  assert.deepEqual(runProtectedArrayLength(artifact,reflect,requestedWritable),expected)
  values++
}
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const source=n=>readFileSync(new URL('lexical-callable-fixtures/owned-record/array-exotic/'+n+'.mjs',dir),'utf8')
const entry='./entry.mjs',read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const runs=[]
for(const [text,blocked,strict] of [[source('reflect'),1,false],[source('strict'),1,true],
  [source('strict').replace("'1', {configurable:false}","'2', {configurable:false}"),2,true]]){
  const expected=sourceShrink({length:4,writable:true,requested:0,requestWritable:false,
    indices:[0,1,2,3].map(i=>({i,configurable:i!==blocked}))})
  const e=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'array-exotic'}))
  const m=createLinkedModuleStepper(e,read),prefix=[]
  for(let r;(r=m.step());)prefix.push(r)
  const result=m.result(), snapshot=m.snapshot().cells.find(c=>c.id===entry+':a').contents.fields
  assert.equal(snapshot[0][0],'length')
  assert.equal(snapshot[0][1].value,expected.length)
  assert.equal(snapshot[0][1].attributes.writable,expected.writable)
  assert.deepEqual(snapshot.slice(1).map(([k])=>Number(k)),expected.live)
  assert.equal(result.output?.value,strict?undefined:expected.length)
  assert.deepEqual(result.trace.map(([,v])=>v).slice(0,1),strict?[4]:[expected.ok])
  assert.equal(prefix.flatMap(r=>r.signals).some(s=>s.kind==='owned-data-descriptor-error'),strict)
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,read).result,result)
  runs.push({result,witness})
}
assert.deepEqual(runs[1].result,runs[2].result)
assert.throws(()=>replayLinkedModulePrefix(runs[2].witness.envelope,{...runs[2].witness,prefix:runs[1].witness.prefix},read),/prefix mismatch/)
console.log(core+' actual core rows, '+values+' Values wrapper rows, 3 exact ESM projections, '+arrayControls()+' native cases')
