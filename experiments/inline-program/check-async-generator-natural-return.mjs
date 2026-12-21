import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const source=name=>readFileSync(new URL('lexical-callable-fixtures/owned-record/async-generator/'+name+'.mjs',dir),'utf8')
const entry='./entry.mjs',read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
function model(){
  const work=[['pulse',10],['intrinsic']],trace=[1],jobs=[],frontiers=[]
  let yielded=0
  while(work.length){
    const [job,i]=work.shift()
    jobs.push(job)
    if(job==='pulse'){trace.push(i);if(i<17)work.push(['pulse',i+1])}
    else if(job==='intrinsic')work.push(['yield'])
    else if(job==='yield'){yielded++;work.push(['consumer',yielded])}
    else if(job==='consumer'){
      if(i===1){trace.push(4);work.push(['yield'])}
      else if(i===2){trace.push(5);work.push(['natural-return'])}
      else trace.push(50)
    }else if(job==='natural-return'){trace.push(4);work.push(['consumer',3])}
    frontiers.push(work.map(([k])=>k))
  }
  return {trace,jobs,frontiers}
}
const intended=model()
const trace=[]
async function* authored(n){try{n=await Promise.resolve(4);yield n;yield n+1;return n}finally{trace.push(n)}}
const it=authored(9)
assert.deepEqual(await it.next(),{value:4,done:false})
assert.deepEqual(await it.next(),{value:5,done:false})
assert.deepEqual(trace,[])
let done=false
const third=it.next().then(x=>{done=true;return x})
assert.equal(done,false)
assert.deepEqual(trace,[])
assert.deepEqual(await third,{value:4,done:true})
assert.deepEqual(trace,[4])
assert.deepEqual(await it.next(),{value:undefined,done:true})
assert.deepEqual(trace,[4])
const pulse=[]
const chain=[10,11,12,13,14,15,16,17].reduce((p,n)=>p.then(()=>pulse.push(n)),Promise.resolve(0))
async function* withPulse(n){try{n=await Promise.resolve(4);yield n;yield n+1;return n}finally{pulse.push(n)}}
pulse.push(1)
for await(const n of withPulse(9))pulse.push(n)
pulse.push(50)
await chain
assert.deepEqual(pulse,intended.trace)
const ex=source('exhaust')
const alternate=ex.replace(/(Promise\.resolve\(0\)\.then\([^\n]+\);)\nobserve\(1\);/,'observe(1);\n$1')
assert.notEqual(ex,alternate)
const label=j=>j.kind==='owned-async-pulse'?'pulse':j.reaction
const runs=[]
for(const text of [ex,source('continue'),alternate]){
  const e=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'owned-async-generator-completion'}))
  const m=createLinkedModuleStepper(e,read),prefix=[]
  for(let r;(r=m.step());)prefix.push(r)
  const out=m.result()
  assert.deepEqual(out.trace.map(([,v])=>v),intended.trace)
  assert.equal(out.output.value,7)
  assert.deepEqual(prefix.slice(1).map(r=>label(r.job)),intended.jobs)
  assert.deepEqual(prefix.slice(1).map(r=>r.after.queue.map(label)),intended.frontiers)
  const terminal=prefix.find(r=>r.job.reaction==='natural-return')
  assert.deepEqual(terminal.signals.filter(s=>s.kind==='observe').map(s=>s.value.value),[4])
  assert.equal(prefix.filter(r=>r.job.reaction==='natural-return').length,1)
  assert(!prefix.some(r=>r.job.reaction==='return-await'))
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,read).result,out)
  runs.push({out,witness})
}
assert.deepEqual(runs[0].out,runs[2].out)
assert.throws(()=>replayLinkedModulePrefix(runs[2].witness.envelope,{...runs[2].witness,prefix:runs[0].witness.prefix},read),/prefix mismatch/)
console.log('2 authored native termination controls and 3 actual linked natural-return histories')
