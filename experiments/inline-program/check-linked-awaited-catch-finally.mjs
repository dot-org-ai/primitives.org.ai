import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/array-for-of-await-catch/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const entry='./entry.mjs'
const compile=code=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:code},entry,{ownedRecords:'array-for-of-resume'}))
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
function project(code) {
  const pairs=[...code.matchAll(/await \(item === (\d+) \? Promise.reject\((\d+)\) : Promise.resolve\((\d+)\)\)/g)].map(m=>m.slice(1).map(Number))
  assert.equal(pairs.length,1)
  const [,name,rejectAt,rejected,fulfilled]=/catch \((\w+)\) \{\s+observe\(\1\);\s+await \(\1 === (\d+) \? Promise.reject\((\d+)\) : Promise.resolve\((\d+)\)\);\s+observe\(\1\);\s+if \(\1 === 42\)\s+continue;\s+throw \1;/.exec(code)
  assert.equal(name,'reason')
  const catchBranch=[rejectAt,rejected,fulfilled].map(Number)
  const rows=[5,8,99], reads=[], trace=[], catches=[], waits=[]
  let reason, region
  for(let index=0;index<rows.length;index++){
    const item=rows[index]
    reads.push(item);trace.push(item)
    waits.push(['body',index+1,undefined,undefined,undefined])
    let pending='normal', value
    if(item===pairs[0][0]){
      const bound=pairs[0][1]
      catches.push([index,bound,'body',waits.length]);trace.push(bound)
      waits.push(['catch',index+1,undefined,undefined,bound])
      if(bound===catchBranch[0]){pending='throw';value=catchBranch[1]}
      else {
        trace.push(bound)
        if(bound===42)pending='continue'
        else {pending='throw';value=bound}
      }
    } else {
      trace.push(60)
      if(item===5){rows[1]=9;pending='continue'}
      if(item===9)pending='break'
    }
    trace.push(70)
    waits.push(['outer-cleanup',index+1,pending,value,undefined])
    trace.push(71)
    if(pending==='throw'){reason=value;region='catch';break}
    if(pending==='break')break
  }
  const output=reason===undefined?rows[1]:undefined
  if(output!==undefined)trace.push(output)
  return {reads,trace,catches,waits,reason,region,output}
}
const runs=[]
for(const fixture of ['success','continue','rethrow','catch-reject','alternate']){
  const alternate=fixture==='alternate'
  let code=readFileSync(new URL((alternate?'catch-reject':fixture)+'/emitted/entry.mjs',base),'utf8')
  if(alternate)code=code.replace('Promise.reject(77)','Promise.reject(43)')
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
    return [ownedSuspension.region,ownedLoop.index,ownedLoop.cleanup?.pending.kind,ownedLoop.cleanup?.pending.value,ownedLoop.catcher?.bound]
  }),expectation.waits)
  if(!alternate){
    const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',fileURLToPath(new URL('native.mjs',base)),fixture],{timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
    assert.deepEqual(native.trace.filter(v=>typeof v==='number'),expectation.trace)
    assert.equal(native.output,expectation.output)
    assert.equal(native.reason,expectation.reason)
  }
  if(alternate){
    const tmp=mkdtempSync(join(tmpdir(),'esm-catch-own-'))
    try {
      const file=join(tmp,'entry.mjs')
      writeFileSync(file,code)
      const driver=join(tmp,'driver.mjs')
      writeFileSync(driver,"const trace=[]; globalThis.observe=x=>trace.push(x); let reason, output; try{output=(await import('./entry.mjs')).latest}catch(e){reason=e} console.log(JSON.stringify({trace,reason,output}));")
      const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',driver],{timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
      assert.deepEqual(native,{trace:expectation.trace,reason:expectation.reason})
    } finally {rmSync(tmp,{recursive:true,force:true})}
  }
  const origin=all.find(s=>s.kind==='owned-loop-propagate-rejection')?.origin
  const replay={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(steps))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,replay,port).result,result)
  runs.push({envelope,result,replay,origin})
}
const a=runs.at(-3), b=runs.at(-1)
assert.equal(a.result.rejection,b.result.rejection)
assert.notDeepEqual(a.result.trace,b.result.trace)
assert.deepEqual([a.origin.region,a.origin.occurrence,b.origin.region,b.origin.occurrence],['catch',4,'catch',4])
assert.notEqual(a.origin.bodySite,b.origin.bodySite)
assert.throws(()=>replayLinkedModulePrefix(b.envelope,{...b.replay,prefix:a.replay.prefix},port),/mismatch/i)
assert.throws(()=>compile(readFileSync(new URL('rethrow/emitted/entry.mjs',base),'utf8').replace('observe(70);','observe(reason);')),/Invalid bounded owned async/)
console.log('5 linked source projections and 5 exact native cases; equal reason43 for explicit rethrow vs catch-await rejection, distinct histories')
