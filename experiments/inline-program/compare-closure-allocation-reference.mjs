import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {parseClosureSource} from './closure-source-parser.mjs'
import {interpret} from './closure-source-reference.mjs'

const root=join(resolve(process.argv[2]??''),'experiments/durable-follow-up')
const load=file=>import(pathToFileURL(join(root,file)).href)
const {compileNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {createLinkedModuleStepper}=await load('linked-module-envelope.mjs')
const entry='./entry.mjs', left='./left.mjs', right='./right.mjs'
const sources=Object.fromEntries([entry,left,right].map(file=>[file,readFileSync(join(root,'lexical-callable-fixtures/nested-reply',file),'utf8')]))
const {envelope}=compileNamespaceSourceMapping(sources,entry)
for(const [fulfilled,rightValue] of [[true,9],[true,4],[false,9]]){
 const replies=[{owner:right,occurrence:1,fulfilled,...(fulfilled?{value:rightValue}:{})},{owner:left,occurrence:1,fulfilled:true,value:4}]
 const independent=replies.map(reply=>{
  const parsed=parseClosureSource(sources[reply.owner])
  return interpret(parsed.body,[{site:1,...reply}],'',{...parsed,reportCapture:true,reportAllocations:true})
 })
 const machine=createLinkedModuleStepper(envelope,{
  exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'},fixtureReplyBatch:replies,
 })
 const alloc=[],writes=[]
 for(let i=0;i<30;i++){
  const rec=machine.step()
  if(!rec)break
  assert(i<29)
  for(const signal of rec.signals)if(signal.kind==='allocate-nested-callable'){
   assert.equal(rec.job.kind,'resume-async-closure')
   alloc.push([signal.module,signal.name,signal.occurrence])
  }
  if(rec.job.kind==='resume-async-closure')writes.push(rec.after.capturedParameters.map(c=>c.value))
 }
 assert.deepEqual(alloc,replies.flatMap(({owner},i)=>independent[i].allocations.map(a=>[owner,a.name,a.occurrence])))
 assert.deepEqual(writes.at(-1),[independent[1].capture,independent[0].capture])
 assert.deepEqual(independent[0].allocations.map(a=>a.capture),fulfilled?[rightValue]:[])
 assert.deepEqual(independent[1].allocations.map(a=>a.capture),[4])
}
console.log('3 independent parser/source allocation projections matched linked target')

// Optional second pin supports a closure retained from first to second owned await.
if(process.argv[3]){
 const nextRoot=join(resolve(process.argv[3]),'experiments/durable-follow-up')
 const importNext=file=>import(pathToFileURL(join(nextRoot,file)).href)
 const {compileNamespaceSourceMapping:compile}=await importNext('linked-source-manifest.mjs')
 const {createLinkedModuleStepper:make}=await importNext('linked-module-envelope.mjs')
 const producer='./producer.mjs'
 const sources=Object.fromEntries([entry,producer,'./barrel.mjs','./side.mjs'].map(file=>[
  file,readFileSync(join(nextRoot,'lexical-callable-fixtures/retained-reply',file),'utf8'),
 ]))
 const parsed=parseClosureSource(sources[producer])
 const plan=compile(sources,entry).envelope
 for(const [fulfilled,second] of [[true,1],[true,2],[false,1]]){
  const replies=[{site:1,occurrence:1,fulfilled:true,value:2},{site:2,occurrence:2,fulfilled,...(fulfilled?{value:second}:{})}]
  const model=interpret(parsed.body,replies,'',{...parsed,reportCapture:true,reportAllocations:true})
  const machine=make(plan,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'},
   fixtureReplies:replies.map(r=>({owner:producer,...r}))})
  const records=[]
  for(let i=0;i<24;i++){
   const r=machine.step()
   if(!r)break
   assert(i<23)
   records.push(r)
  }
  const parked=records.find(r=>r.signals.some(s=>s.kind==='allocate-nested-callable'))
  const held=parked.after.asyncClosureFrames[0].nested
  assert.deepEqual(model.allocations,[{name:held.name,capture:held.value,occurrence:held.occurrence}])
  assert.equal(held.allocatedAt,1)
  assert.equal(parked.after.capturedParameters[0].value,parsed.capture)
  assert.equal(records.at(-1).after.capturedParameters[0].value,model.capture)
  assert.equal(machine.result().output?.value,model.output)
 }
 console.log('3 independent retained closure parser/source projections matched linked target')
}
