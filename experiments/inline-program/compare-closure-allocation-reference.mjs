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
