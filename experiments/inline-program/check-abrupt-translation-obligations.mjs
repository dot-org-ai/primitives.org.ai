import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

// Closed source semantics action order; native cases below are independently
// authored and the projected journal is not inferred from native internals.
function model({n,initDelta,throwDelta,cut,yes,no,failInit=false,returnCleanup=true}, mutation){
 const events=[]
 if(failInit && mutation!=='cleanup-outside-region') return {events:[['init-error']],status:'throw',value:0}
 const prior=n+initDelta
 events.push(['init',prior])
 const pending=prior+throwDelta
 events.push(['throw',pending])
 events.push(['finally',mutation==='erase-pending'?null:pending])
 if(!returnCleanup||mutation==='restore-overridden')return {events,status:'throw',value:pending}
 const selected=n<cut?yes:no
 if(mutation==='eager-branches')events.push(['unselected',n<cut?no:yes])
 events.push(['return',prior+selected])
 return {events,status:'return',value:prior+selected}
}
function native({n,initDelta,throwDelta,cut,yes,no,failInit,returnCleanup}){
 const invoke=()=>{
  const prior=(()=>{if(failInit)throw 0;return n+initDelta})()
  try{throw prior+throwDelta}finally{if(returnCleanup)return n<cut?prior+yes:prior+no}
 }
 try{return {status:'return',value:invoke()}}catch(value){return {status:'throw',value}}
}
let checked=0
for(const n of [0,2,3,4])for(const initDelta of [0,2])for(const throwDelta of [0,10])
for(const cut of [1,3])for(const returnCleanup of [false,true])for(const failInit of [false,true]){
 const input={n,initDelta,throwDelta,cut,yes:5,no:7,returnCleanup,failInit}
 const {status,value}=model(input)
 assert.deepEqual({status,value},native(input))
 checked++
}
const seed={n:0,initDelta:2,throwDelta:10,cut:3,yes:5,no:7}
assert.deepEqual(model(seed),{events:[['init',2],['throw',12],['finally',12],['return',7]],status:'return',value:7})
assert.deepEqual(model({...seed,failInit:true}).events,[['init-error']])
for(const [item,mutation] of [
 [seed,'erase-pending'],[seed,'restore-overridden'],[seed,'eager-branches'],[{...seed,failInit:true},'cleanup-outside-region'],
]) assert.notDeepEqual(model(item),model(item,mutation),mutation)
console.log(checked+' native terminal controls, 4 deliberately killed source-model mutants')

if(process.argv[2]){
 const dir=resolve(process.argv[2],'experiments/durable-follow-up')
 const load=name=>import(pathToFileURL(resolve(dir,name)))
 const {compileNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
 const {createLinkedModuleStepper}=await load('linked-module-envelope.mjs')
 const {createOrdinaryTranslationWitness:create,verifyOrdinaryTranslationWitness:verify}=await load('ordinary-translation-witness.mjs')
 const module='./entry.mjs', selector={module,binding:'f'}
 const read=name=>readFileSync(resolve(dir,`lexical-callable-fixtures/ordinary-witness-abrupt/${name}.mjs`),'utf8')
 const base=read('entry')
 let reference
 for(const throwDelta of [10,11]){
  const source=base.replace('throw prior + 10',`throw prior + ${throwDelta}`)
  const {envelope}=compileNamespaceSourceMapping({[module]:source,'./side.mjs':read('side')},module)
  const witness=create(source,envelope,selector)
  assert.equal(witness.format,'portable-ordinary-translation/2')
  assert.deepEqual(verify(source,envelope,selector,witness),witness)
  if(reference)assert.throws(()=>verify(base,envelope,selector,reference),/target relation mismatch/)
  else reference=witness
  const runner=createLinkedModuleStepper(envelope,{exportRead:{module,export:'latest',cell:module+':latest',type:'number'}})
  const calls=[]
  for(let i=0;i<64;i++){
   const step=runner.step()
   if(!step)break
   for(const s of step.signals)if(s.kind==='bounded-ordinary-call')calls.push(s.events)
  }
  const observed=calls.map(events=>events.flatMap(([op,,a,b])=>{
   if(op==='initialize-local')return [['init',b]]
   if(op==='throw-number')return [['throw',a]]
   if(op==='enter-finally')return [['finally',a.value]]
   if(op==='return-finally')return [['return',a]]
   return []
  }))
  assert.deepEqual(observed,[0,3].map(n=>model({...seed,n,throwDelta}).events))
  assert.deepEqual(runner.result().trace.map(([,v])=>v),[9,7])
  assert.equal(runner.result().output.value,12)
 }
 console.log('Two exact /2 artifacts have same outcome but distinct protected pending throw; source witness is not interchangeable')
}
