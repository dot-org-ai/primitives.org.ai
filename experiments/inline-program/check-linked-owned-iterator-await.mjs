import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/custom-iterator-resume/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const entry='./entry.mjs'
const compile=code=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:code},entry,{ownedRecords:'owned-iterator-resume'}))
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
function project(code){
  const [threshold,bodyReason]=/await \(item === (\d+) \? Promise.reject\((\d+)\)/.exec(code).slice(1).map(Number)
  const stop=Number(/if \(item === (\d+)\)\s+break/.exec(code)?.[1])
  const closeReason=Number(/return\(\) \{ observe\(90\); throw (\d+)/.exec(code)?.[1])
  const [failAt,failReason]=(/if \(n === (\d+)\)\s+throw (\d+)/.exec(code)?.slice(1)??[]).map(Number)
  const trace=[], bodies=[], methods=['open'], writes=[]
  let pending, origin, reason, latest=0
  for(let n=0;n<=3;n++){
    methods.push('next');trace.push(n+10)
    if(n===failAt){origin='next';reason=failReason;break}
    if(n===3)break
    const item=n+1
    trace.push(item);bodies.push(item)
    if(item===threshold){pending='throw';origin='body';reason=bodyReason}
    else {latest=item;writes.push(item);if(item===stop)pending='break'}
    if(pending){
      methods.push('return');trace.push(90)
      if(pending==='break'&&Number.isFinite(closeReason)){origin='return';reason=closeReason}
      break
    }
  }
  if(reason===undefined)trace.push(latest)
  return {trace,bodies,methods,writes,pending,origin,reason,output:reason===undefined?latest:undefined}
}
const runs=[]
for(const fixture of ['break','break-throw','pending-throw','exhaust','next-throw','same-close']){
  const alternate=fixture==='same-close'
  let code=readFileSync(new URL((alternate?'break-throw':fixture)+'/emitted/entry.mjs',base),'utf8')
  if(alternate)code=code.replace('throw 99','throw 42')
  const want=project(code), envelope=compile(code), m=createLinkedModuleStepper(envelope,port), steps=[]
  for(let step;(step=m.step());)steps.push(step)
  const signals=steps.flatMap(s=>s.signals), result=m.result()
  const holds=steps.filter(s=>s.after.ownedSuspension)
  assert.deepEqual(holds.map(s=>s.after.ownedLoop.index),want.bodies)
  for(const held of holds){
    assert(!held.signals.some(s=>s.kind==='owned-iterator-call'&&s.method==='return'))
    assert.equal(held.after.ownedSuspension.region,'body')
  }
  assert.deepEqual(signals.filter(s=>s.kind==='owned-iterator-call').map(s=>s.method),want.methods)
  assert.deepEqual(signals.filter(s=>s.kind==='write').map(s=>s.value.value),want.writes)
  assert.equal(signals.find(s=>s.kind==='owned-iterator-close')?.pending,want.pending)
  const origin=signals.find(s=>s.kind==='owned-loop-propagate-rejection')?.origin
  assert.equal(origin?.region??origin?.phase,want.origin)
  assert.deepEqual(result.trace.map(([,v])=>v),want.trace)
  assert.equal(result.output?.value,want.output)
  assert.equal(result.rejection,want.reason)
  if(!alternate){
    const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',fileURLToPath(new URL('native.mjs',base)),fixture],{timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
    assert.deepEqual(native.trace.filter(x=>typeof x==='number'),want.trace)
    assert.equal(native.reason,want.reason)
    assert.equal(native.output,want.output)
  }
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(steps))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,port).result,result)
  runs.push({envelope,result,witness})
}
const a=runs[2],b=runs.at(-1)
assert.deepEqual(a.result,b.result)
assert.throws(()=>replayLinkedModulePrefix(b.envelope,{...b.witness,prefix:a.witness.prefix},port),/mismatch/i)
console.log('6 actual linked source projections and 5 native comparisons; equal result/trace42 cannot exchange close origin or replay history')
