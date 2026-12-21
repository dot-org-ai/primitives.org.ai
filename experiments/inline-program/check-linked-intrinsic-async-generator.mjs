import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {asyncGeneratorSourceControls} from './check-async-generator-queue-source.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const source=n=>readFileSync(new URL('lexical-callable-fixtures/owned-record/async-generator/'+n+'.mjs',dir),'utf8')
const entry='./entry.mjs',read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const original=source('break')
const alternative=original.replace(/(Promise\.resolve\(0\)\.then\([^\n]+\);)\nobserve\(1\);/,'observe(1);\n$1')
assert.notEqual(original,alternative)
// Small independent source control calculus: early for-await is admitted only
// with this already-resolved intrinsic await and bounded Promise pulse chain.
function abstractSchedule(throwing) {
  const queue=[['pulse',10],['intrinsic']],ord=[],seen=[1],bounds=[]
  let closing=false
  while(queue.length) {
    const [type,n]=queue.shift()
    ord.push([type,n])
    if(type==='pulse'){
      seen.push(n)
      if(n<15)queue.push(['pulse',n+1])
    } else if(type==='intrinsic')queue.push(['yield'])
    else if(type==='yield')queue.push(['consumer'])
    else if(type==='consumer'){
      if(closing){if(!throwing)seen.push(50)}
      else{seen.push(4);closing=true;queue.push(['return-await'])}
    } else if(type==='return-await'){seen.push(4);queue.push(['consumer'])}
    bounds.push(queue.map(x=>x[0]))
  }
  return {ord,seen,bounds}
}
function queueLabel(x){return x.kind==='owned-async-pulse'?'pulse':x.reaction}
const runs=[]
for(const [text,throwing] of [[original,false],[source('throw'),true],[alternative,false]]){
  const expected=abstractSchedule(throwing)
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'owned-async-generator'}))
  const m=createLinkedModuleStepper(envelope,read),prefix=[]
  for(let r;(r=m.step());)prefix.push(r)
  const result=m.result(), signals=prefix.flatMap(r=>r.signals)
  assert.deepEqual(result.trace.map(([,v])=>v),expected.seen)
  assert.equal(result.output?.value,throwing?undefined:7)
  assert.equal(signals.find(s=>s.kind==='owned-async-generator-body-throw')?.completion.value,throwing?42:undefined)
  assert.deepEqual(prefix.slice(1).map(x=>queueLabel(x.job)),expected.ord.map(x=>x[0]))
  assert.deepEqual(prefix.slice(1).map(x=>x.after.queue.map(queueLabel)),expected.bounds)
  assert.throws(()=>createLinkedModuleStepper(envelope,{...read,fixtureReply:{module:entry,fulfilled:true}}))
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,result)
  runs.push({result,witness})
}
assert.deepEqual(runs[0].result,runs[2].result)
assert.throws(()=>replayLinkedModulePrefix(runs[2].witness.envelope,{...runs[2].witness,prefix:runs[0].witness.prefix},read),/prefix mismatch/)
await asyncGeneratorSourceControls()
console.log('3 exact linked FIFO traces and 5 separately authored native source cases')
