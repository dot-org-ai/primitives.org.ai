import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/array-loop-mixed-completion/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const entry='./entry.mjs'
const compile=code=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:code},entry,{ownedRecords:'owned-mixed-catch'}))
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const primitive=new Map([['undefined',{kind:'undefined'}],['null',null],['false',false],['0',0]])
const runs=[]
for(const kind of ['undefined','null','false','zero'])for(const lane of ['mixed','terminal']){
  const name=kind+'-'+lane
  const code=readFileSync(new URL(name+'/emitted/entry.mjs',base),'utf8')
  const [,literal]=/item === 5 \? Promise.reject\((undefined|null|false|0)\)/.exec(code)
  const tag=primitive.get(literal)
  assert.match(code,new RegExp('reason === '+literal))
  const continues=/observe\(61\);\s+continue;/.test(code)
  assert.equal(continues,lane==='mixed')
  const publicError={kind:'owned-error',name:'TypeError',cause:7}
  const bound=continues?[tag,{...publicError,identity:entry+':first'}]:[tag]
  const resultPayload=continues?publicError:tag
  const visits=continues?[5,8]:[5]
  const envelope=compile(code), m=createLinkedModuleStepper(envelope,port), steps=[]
  for(let step;(step=m.step());)steps.push(step)
  const waits=steps.filter(s=>s.after.ownedLoop?.catcher)
  assert.deepEqual(waits.map(s=>s.after.ownedLoop.catcher.bound),bound)
  assert(waits.every(s=>Object.hasOwn(s.after.ownedLoop.catcher,'bound')))
  assert.deepEqual(waits.map(s=>s.after.ownedSuspension.region),visits.map(()=> 'catch'))
  assert(waits.every(s=>!s.signals.some(x=>x.kind==='owned-for-of-next')))
  const result=m.result(), signals=steps.flatMap(s=>s.signals)
  assert.equal(result.status,'SourceThrow')
  assert.equal(result.output,undefined)
  assert(Object.hasOwn(result,'rejection'))
  assert.deepEqual(result.rejection,resultPayload)
  assert.deepEqual(signals.filter(s=>s.kind==='owned-for-of-next').map(s=>s.value.value),visits)
  assert.deepEqual(signals.filter(s=>s.kind==='owned-loop-catch').map(s=>s.value),bound)
  assert.deepEqual(signals.find(s=>s.kind==='owned-loop-propagate-rejection').value,bound.at(-1))
  const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',fileURLToPath(new URL('native.mjs',base)),name],{timeout:2000,maxBuffer:8192}))
  assert.deepEqual(native.trace.filter(v=>typeof v==='number'),result.trace.map(([,v])=>v))
  assert.deepEqual(native.caught,continues?[tag,'error:first']:[tag])
  assert.deepEqual(native.rejection,resultPayload)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(steps))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,port).result,result)
  const altered=structuredClone(witness), frame=altered.prefix.find(s=>s.after.ownedLoop?.catcher).after.ownedLoop.catcher
  delete frame.bound
  assert.throws(()=>replayLinkedModulePrefix(envelope,altered,port),/mismatch/i)
  frame.bound=literal==='null'?{kind:'undefined'}:null
  assert.throws(()=>replayLinkedModulePrefix(envelope,altered,port),/mismatch/i)
  runs.push({result,witness,envelope,lane})
}
const mixed=runs.filter(r=>r.lane==='mixed')
for(const alternate of mixed.slice(1)){
  assert.deepEqual(mixed[0].result,alternate.result)
  assert.throws(()=>replayLinkedModulePrefix(alternate.envelope,{...alternate.witness,prefix:mixed[0].witness.prefix},port),/mismatch/i)
}
console.log('8 actual linked and native histories; three identical whole-public-result cross-tag histories are not interchangeable')
