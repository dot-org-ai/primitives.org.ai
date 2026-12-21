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
const base=new URL('lexical-callable-fixtures/computed-async-return/',dir)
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
  const [receiver,bodyMarker,getMarker]=[/value: (\d+),/,/observe\((\d+)\);\n    return/,/get then\(\) \{\n        observe\((\d+)\)/].map(p=>Number(p.exec(text)[1]))
  const method=text.includes('return function(resolve, reject)')
  const [kind,scalar]=!method?['get-throw',Number(/        throw (\d+);/.exec(text)[1])]:
    text.includes('resolve(this.value)')?['fulfill',receiver]:['reject',Number(/reject\((\d+)\)/.exec(text)[1])]
  const native=asyncReturnProjection('return',kind,scalar)
  const consumed=kind==='fulfill'?scalar+1:text.includes('.catch(e =>')?scalar+1:scalar
  return {receiver,bodyMarker,getMarker,method,kind,scalar,native,consumed}
}
const histories=[]
for(const [fixture,variant] of [['fulfilled',null],['rejection',null],['recovered',null],['getthrow',null],['fulfilled','zero'],['getthrow','same42']]){
  const text=Object.fromEntries([entry,owner,sibling].map(n=>[n,readFileSync(new URL(fixture+'/'+n.slice(2),base),'utf8')]))
  if(variant==='zero')text[owner]=text[owner].replace('value: 7','value: 0')
  if(variant==='same42')text[owner]=text[owner].replace('throw 46','throw 42')
  const want=model(text[owner])
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(text,entry,{asyncDag:'computed-aggregate-dag'}))
  const m=createLinkedModuleStepper(envelope,port),rows=[]
  for(let s;(s=m.step());)rows.push(s)
  const boot=rows[0]
  assert.deepEqual(boot.signals.map(s=>s.value.value),[1,want.bodyMarker,want.getMarker,2])
  assert.equal(rows.flatMap(s=>s.transitions).filter(t=>t[0]==='get-owned-async-return-then').length,1)
  const ownCell=s=>s.cells.find(c=>c.id===owner+':result').contents
  assert.equal(ownCell(boot.after).kind,'uninitialized')
  const adoption=rows.filter(r=>r.job.kind==='computed-async-return-adopt')
  assert.equal(adoption.length,Number(want.method))
  if(want.method){
    assert.equal(rows.indexOf(adoption[0]),1)
    assert.deepEqual(adoption[0].signals.map(s=>s.value.value),[want.receiver])
    assert.equal(ownCell(adoption[0].after).kind,'uninitialized')
  }
  const firstInput=rows.find(r=>r.job.kind==='computed-aggregate-input'&&r.job.inputIndex===0)
  const slot=firstInput.after.records.find(r=>r.id===owner).computedAggregate.slots[0]
  assert.deepEqual(slot,{fulfilled:want.kind==='fulfill'||fixture==='recovered',payload:want.consumed})
  const actual=m.result()
  assert.equal(actual.output.value,want.consumed)
  assert.deepEqual({trace:actual.trace.map(([,x])=>x),latest:actual.output.value},native(text,fixture))
  assert.throws(()=>createLinkedModuleStepper(envelope,{fixtureReplies:[]}),/does not admit fixture replies/)
  assert.throws(()=>compileStaticGraph({...text,[owner]:text[owner].replace('return {','return await {')},entry,{asyncDag:'computed-aggregate-dag'}),/Expected an actual returned owned thenable/)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(rows))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,port).result,actual)
  histories.push({actual,envelope,witness})
}
const [,callbackReject,,,,getterReject]=histories
assert.equal(callbackReject.actual.output.value,getterReject.actual.output.value)
assert.notDeepEqual(callbackReject.actual.trace,getterReject.actual.trace)
assert.throws(()=>replayLinkedModulePrefix(getterReject.envelope,{...getterReject.witness,prefix:callbackReject.witness.prefix},port),/prefix mismatch/)
console.log('6 real async return thenable/native cases; same42 from callable vs Get, distinct replay')
