import {asyncReturnProjection} from './check-async-return-thenable-source.mjs'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'

const id=n=>'./'+n+'.mjs',entry=id('entry'),owner=id('owner'),sibling=id('sibling')
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/computed-return-await/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
function native(source,expectedMode){
  const temp=mkdtempSync(join(tmpdir(),'owned-thenable-native-proof-'))
  try{
    mkdirSync(join(temp,expectedMode))
    for(const [name,text] of Object.entries(source))writeFileSync(join(temp,expectedMode,name),text)
    writeFileSync(join(temp,'native.mjs'),readFileSync(new URL('native.mjs',base),'utf8'))
    return JSON.parse(execFileSync('node',['--max-old-space-size=32',join(temp,'native.mjs'),expectedMode],
      {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
  }finally{rmSync(temp,{recursive:true,force:true})}
}
function model(text){
  const mode=text.includes('return await {')?'await':'return'
  const receiver=Number(/value: (\d+),/.exec(text)[1])
  const method=text.includes('return function(resolve, reject)')
  const [kind,value]=!method?['get-throw',Number(/throw (\d+);/.exec(text)[1])]:
    text.includes('resolve(this.value)')?['fulfill',receiver]:['reject',Number(/reject\((\d+)\)/.exec(text)[1])]
  const {internal}=asyncReturnProjection(mode,kind,value)
  const catches=internal.includes('body:caught')
  const recovered=catches?value+Number(/return error \+ (\d+);/.exec(text)[1]):value
  const successful=catches||kind==='fulfill'
  return {mode,receiver,method,catches,successful,scalar:successful?recovered+1:recovered}
}
const runs=[]
for(const [fixture,change] of [['bare',null],['awaited',null],['bareful',null],['awaitful',null],['getter',null],['getter','same42']]){
  const text=Object.fromEntries([entry,owner,sibling].map(n=>[n,readFileSync(new URL(fixture+'/'+n.slice(2),base),'utf8')]))
  if(change)text[owner]=text[owner].replace('throw 46','throw 42')
  const r=model(text[owner])
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(text,entry,{asyncDag:'computed-aggregate-dag'}))
  const m=createLinkedModuleStepper(envelope,port),steps=[]
  for(let step;(step=m.step());)steps.push(step)
  const own=s=>s.records.find(x=>x.id===owner)
  const cell=s=>s.cells.find(c=>c.id===owner+':result').contents
  assert.deepEqual(steps[0].signals.map(s=>s.value.value),[1,3,5,2])
  assert.deepEqual(own(steps[0].after).computedAsyncCatch,r.mode==='await'?[{inputIndex:0,phase:'await-return'}]:undefined)
  assert.equal(cell(steps[0].after).kind,'uninitialized')
  const adoption=steps.filter(s=>s.job.kind==='computed-async-return-adopt')
  const resume=steps.filter(s=>s.job.kind==='computed-async-return-resume')
  assert.equal(adoption.length,Number(r.method))
  assert.equal(resume.length,Number(r.mode==='await'))
  if(r.method)assert.deepEqual(adoption[0].signals.map(s=>s.value.value),[r.receiver])
  if(resume.length){
    assert.equal(own(resume[0].after).computedAsyncCatch,undefined)
    assert.equal(cell(resume[0].after).kind,'uninitialized')
    assert.deepEqual(resume[0].signals.map(s=>s.value.value),r.catches?[14]:[])
    if(adoption.length)assert(steps.indexOf(adoption[0])<steps.indexOf(resume[0]))
  }
  const arrival=steps.find(s=>s.job.kind==='computed-aggregate-input'&&s.job.inputIndex===0)
  assert.deepEqual(own(arrival.after).computedAggregate.slots[0],{fulfilled:r.successful,payload:r.scalar})
  const result=m.result()
  assert.equal(result.output.value,r.scalar)
  const trace=result.trace.map(([,v])=>v)
  assert.deepEqual({trace,latest:result.output.value},native(text,fixture))
  assert.throws(()=>createLinkedModuleStepper(envelope,{fixtureReplies:[]}),/does not admit fixture replies/)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(steps))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,port).result,result)
  runs.push({trace,result,envelope,witness})
}
const [,caught,bare,awaited,,lookup]=runs
assert.equal(bare.result.output.value,awaited.result.output.value)
assert(bare.trace.indexOf(11)<bare.trace.indexOf(22)&&awaited.trace.indexOf(11)>awaited.trace.indexOf(22))
assert.equal(caught.result.output.value,lookup.result.output.value)
for(const [a,b] of [[bare,awaited],[caught,lookup]]){
  assert.notDeepEqual(a.trace,b.trace)
  assert.throws(()=>replayLinkedModulePrefix(b.envelope,{...b.witness,prefix:a.witness.prefix},port),/prefix mismatch/)
}
console.log('6 exact checked/native return-await cases: only retained catch scopes, same outputs with distinct histories')
