import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/array-loop-owned-error/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const entry='./entry.mjs'
const compile=code=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:code},entry,{ownedRecords:'owned-error-catch'}))
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
function project(code){
  const [first,second]=[...code.matchAll(/const (first|second) = new TypeError\('([^']+)', \{ cause: (\d+) \}\);/g)].map(m=>({cell:m[1],message:m[2],cause:Number(m[3])}))
  assert(first&&second);assert.equal(first.message,second.message);assert.equal(first.cause,second.cause)
  const [,at,selected]=/await \(item === (\d+) \? Promise.reject\((first|second)\)/.exec(code)
  const marker=Object.fromEntries([...code.matchAll(/if \(reason === (first|second)\)\s+observe\((\d+)\);/g)].map(m=>[m[1],Number(m[2])]))
  const [,cleanupAt,cleanupRaw]=/await \(item === (\d+) \? Promise.reject\((\d+)\)/.exec(code.split('finally')[1])??[]
  const trace=[]
  let output, reason, identity, origin
  for(const item of [5,8,99]){
    trace.push(item)
    if(item===Number(at)){
      identity=entry+':'+selected
      trace.push(first.cause,'TypeError',marker[selected])
    }
    trace.push(70)
    if(item===Number(cleanupAt)){reason=Number(cleanupRaw);origin='outer-cleanup';break}
    trace.push(71)
    if(identity){reason={kind:'owned-error',name:'TypeError',cause:first.cause};origin='catch';break}
  }
  if(reason===undefined){output=8;trace.push(output)}
  return {trace,identity,reason,output,origin}
}
const runs=[]
for(const [name,collapse] of [['primary',false],['other',false],['cleanup-reject',false],['success',false],['primary',true],['other',true]]){
  let code=readFileSync(new URL(name+'/emitted/entry.mjs',base),'utf8')
  if(collapse)code=code.replace('observe(62);','observe(61);')
  const want=project(code), envelope=compile(code), runner=createLinkedModuleStepper(envelope,port), steps=[]
  for(let step;(step=runner.step());)steps.push(step)
  const result=runner.result(), all=steps.flatMap(s=>s.signals)
  const wait=steps.find(s=>s.after.ownedLoop?.catcher)
  const cleanup=steps.find(s=>s.after.ownedLoop?.cleanup?.pending.kind==='throw')
  assert.equal(wait?.after.ownedLoop.catcher.bound.identity,want.identity)
  assert.equal(cleanup?.after.ownedLoop.cleanup.pending.value.identity,want.identity)
  const thrown=all.find(s=>s.kind==='owned-loop-propagate-rejection')
  assert.equal(thrown?.origin.region,want.origin)
  if(want.origin==='catch')assert.equal(thrown.value.identity,want.identity)
  assert.deepEqual(result.trace.map(([,v])=>v),want.trace)
  assert.deepEqual(result.rejection,want.reason)
  assert.equal(result.output?.value,want.output)
  if(want.reason?.kind==='owned-error')assert.deepEqual(Object.keys(result.rejection).sort(),['cause','kind','name'])
  if(!collapse){
    const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',fileURLToPath(new URL('native.mjs',base)),name],{timeout:2000,maxBuffer:8192}))
    assert.deepEqual(native.trace.filter(v=>typeof v!=='string'||!v.startsWith('pulse-')),want.trace)
    assert.equal(native.output,want.output)
    assert.deepEqual(native.rejection,want.reason)
    if(want.origin==='catch')assert.equal(entry+':'+native.identity,want.identity)
  }
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(steps))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,port).result,result)
  runs.push({result,envelope,witness,id:want.identity})
}
const a=runs.at(-2),b=runs.at(-1)
assert.deepEqual(a.result,b.result)
assert.notEqual(a.id,b.id)
assert.throws(()=>replayLinkedModulePrefix(b.envelope,{...b.witness,prefix:a.witness.prefix},port),/mismatch/i)
console.log('6 actual Error identity tapes and 4 exact native controls; genuinely distinct error cells with identical full public projection cannot exchange replay history')
