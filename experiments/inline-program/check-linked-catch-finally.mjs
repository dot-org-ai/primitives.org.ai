import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/array-for-of-catch-finally/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const entry='./entry.mjs'
const compile=code=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:code},entry,{ownedRecords:'array-for-of-resume'}))
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
function project(code) {
  const pairs=[...code.matchAll(/await \(item === (\d+) \? Promise.reject\((\d+)\) : Promise.resolve\((\d+)\)\)/g)].map(m=>m.slice(1).map(Number))
  assert.equal(pairs.length,2)
  const [,catchName,fallback,rethrowName,add]=/catch \((\w+)\) \{\s+observe\(\1\);\s+if \(\1 === (\d+)\)\s+continue;\s+throw (\w+) \+ (\d+);/.exec(code)
  assert.equal(catchName,rethrowName)
  const rows=[5,8,99], reads=[], trace=[], catches=[], waits=[]
  let reason, region
  for(let index=0;index<rows.length;index++){
    const item=rows[index]
    reads.push(item);trace.push(item)
    waits.push(['body',index+1,undefined,undefined])
    let pending='normal', value
    if(item===pairs[0][0]){
      const bound=pairs[0][1]
      catches.push([index,bound,'body',waits.length]);trace.push(bound)
      if(bound===Number(fallback))pending='continue'
      else {pending='throw';value=bound+Number(add)}
    } else {
      trace.push(60)
      if(item===5){rows[1]=9;pending='continue'}
      if(item===9)pending='break'
    }
    trace.push(70)
    waits.push(['outer-cleanup',index+1,pending,value])
    if(item===pairs[1][0]){reason=pairs[1][1];region='outer-cleanup';break}
    trace.push(71)
    if(pending==='throw'){reason=value;region='catch';break}
    if(pending==='break')break
  }
  const output=reason===undefined?rows[1]:undefined
  if(output!==undefined)trace.push(output)
  return {reads,trace,catches,waits,reason,region,output}
}
const runs=[]
for(const fixture of ['success','continue','rethrow','cleanup-reject','alternate']){
  const alternate=fixture==='alternate'
  let code=readFileSync(new URL((alternate?'cleanup-reject':fixture)+'/emitted/entry.mjs',base),'utf8')
  if(alternate)code=code.replace('Promise.reject(43)','Promise.reject(42)')
  const expectation=project(code), envelope=compile(code), machine=createLinkedModuleStepper(envelope,port), steps=[]
  for(let step;(step=machine.step());)steps.push(step)
  const all=steps.flatMap(s=>s.signals), result=machine.result()
  assert.deepEqual(result.trace.map(([,v])=>v),expectation.trace)
  assert.equal(result.output?.value,expectation.output)
  assert.equal(result.rejection,expectation.reason)
  assert.equal(all.find(s=>s.kind==='owned-loop-propagate-rejection')?.origin.region,expectation.region)
  assert.deepEqual(all.filter(s=>s.kind==='owned-for-of-next').map(s=>s.value.value),expectation.reads)
  assert.deepEqual(all.filter(s=>s.kind==='owned-loop-catch').map(s=>[s.index,s.value,s.origin.region,s.origin.occurrence]),expectation.catches)
  assert.deepEqual(steps.filter(s=>s.after.ownedSuspension).map(s=>{
    const {ownedLoop,ownedSuspension}=s.after
    if(ownedSuspension.region==='outer-cleanup')assert(!s.signals.some(x=>x.kind==='owned-for-of-next'))
    return [ownedSuspension.region,ownedLoop.index,ownedLoop.cleanup?.pending.kind,ownedLoop.cleanup?.pending.value]
  }),expectation.waits)
  if(!alternate){
    const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',fileURLToPath(new URL('native.mjs',base)),fixture],{timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
    assert.deepEqual(native.trace.filter(v=>typeof v==='number'),expectation.trace)
    assert.equal(native.output,expectation.output)
    assert.equal(native.reason,expectation.reason)
  }
  const replay={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(steps))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,replay,port).result,result)
  runs.push({envelope,result,replay})
}
const a=runs.at(-2), b=runs.at(-1)
assert.equal(a.result.rejection,b.result.rejection)
assert.notDeepEqual(a.result.trace,b.result.trace)
assert.throws(()=>replayLinkedModulePrefix(b.envelope,{...b.replay,prefix:a.replay.prefix},port),/mismatch/i)
assert.throws(()=>compile(readFileSync(new URL('rethrow/emitted/entry.mjs',base),'utf8').replace('observe(70);','observe(reason);')),/Invalid bounded owned async/)
console.log('5 linked source projections; 4 native exact; genuine alternate catches 42 instead of 43, both cleanup reject99')
