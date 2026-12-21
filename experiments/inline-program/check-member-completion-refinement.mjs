import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {reduceOwnedMemberCall}=await import(new URL('owned-member-call.mjs',dir))
const typedError=(origin,reason)=>({kind:'throw',error:'TypeError',origin,reason})
const outcomes=['read','write','throw','write-throw']
const scalar=12
function sourceRule(initial,ops){
  const effects=[['GetValue',initial]]
  if(initial==='fault') return {effects,completion:typedError('lookup','no receiver'),slot:initial}
  const stop=ops.findIndex(op=>op.endsWith('throw'))
  const prefix=ops.slice(0,stop<0?ops.length:stop+1)
  let slot=initial
  for(const [i,op] of prefix.entries()){
    effects.push(['argument',i,op])
    if(op.startsWith('write')) {slot='new'; effects.push(['install',slot])}
  }
  if(stop>=0)return {effects,completion:typedError('argument','stop '+stop),slot}
  effects.push(['IsCallable',initial])
  if(initial==='scalar')return {effects,completion:typedError('IsCallable','Owned member is not callable'),slot}
  effects.push(['frame','receiver',initial,ops.map((_,i)=>i+1)])
  return {effects,completion:{kind:'return',value:scalar},slot}
}
function target(initial,ops){
  const effects=[]
  let slot=initial
  const completion=reduceOwnedMemberCall({
    reference(){
      effects.push(['GetValue',slot])
      return slot==='fault'?typedError('lookup','no receiver'):{kind:'normal',value:{target:slot,receiver:'receiver'}}
    },
    argument({op,i}){
      effects.push(['argument',i,op])
      if(op.startsWith('write')) {slot='new';effects.push(['install',slot])}
      return op.endsWith('throw')?typedError('argument','stop '+i):{kind:'normal',value:i+1}
    },
    isCallable(target){effects.push(['IsCallable',target]);return target!=='scalar'},
    invoke(target,args,receiver){effects.push(['frame',receiver,target,args]);return scalar},
  },ops.map((op,i)=>({op,i})))
  return {effects,completion,slot}
}
const list=[[],...outcomes.map(x=>[x]),...outcomes.flatMap(x=>outcomes.map(y=>[x,y])),
  ...outcomes.flatMap(x=>outcomes.flatMap(y=>outcomes.map(z=>[x,y,z])))]
let checked=0
for(const callee of ['fault','old','new','scalar']) for(const ops of list){
  const specification=sourceRule(callee,ops)
  assert.deepEqual(target(callee,ops),specification)
  checked++
}
const left=sourceRule('old',['read','throw','write'])
const right=sourceRule('old',['write','throw','read'])
assert.deepEqual(left.completion,right.completion)
assert.notDeepEqual(left.effects,right.effects)
assert.throws(()=>assert.deepEqual({...right,effects:[...right.effects,['frame','receiver','new',[1]]]},right))
assert.throws(()=>assert.deepEqual({...right,effects:right.effects.slice(0,-1)},right))

const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const text=readFileSync(new URL('lexical-callable-fixtures/owned-record/reference-arguments/abrupt.mjs',dir),'utf8')
const entry='./entry.mjs',read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const runs=[]
for(const src of [text,text.replace('(owner.run = replacement, 1)','(owner.run = old, 1)')]) {
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:src},entry,{ownedRecords:'reference-arguments'}))
  const m=createLinkedModuleStepper(envelope,read),prefix=[]
  for(let r;(r=m.step());) prefix.push(r)
  const result=m.result()
  assert.deepEqual(result.trace.map(([,v])=>v),[7])
  assert.equal(result.output,undefined)
  const effects=prefix.flatMap(x=>x.signals).filter(s=>['owned-member-reference','owned-argument-install','owned-method-throw','owned-ordinary-frame'].includes(s.kind))
  assert.deepEqual(effects.map(s=>s.kind),['owned-member-reference','owned-argument-install','owned-method-throw'])
  assert.equal(effects[2].completion.origin,'argument-GetValue')
  assert.equal(effects[0].target===effects[1].target,src!==text)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,result)
  runs.push({result,witness})
}
assert.deepEqual(runs[0].result,runs[1].result)
assert.throws(()=>replayLinkedModulePrefix(runs[1].witness.envelope,{...runs[1].witness,prefix:runs[0].witness.prefix},read),/prefix mismatch/)
console.log(checked+' exact reducer traces; 2 independent linked abort variants; early frame/deleted effect mutants rejected')
