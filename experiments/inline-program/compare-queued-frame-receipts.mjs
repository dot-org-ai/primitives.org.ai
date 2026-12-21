import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {executeSource,executeTarget,lower} from './bounded-queue-model.mjs'
import {parseClosureSource} from './closure-source-parser.mjs'
import {interpret} from './closure-source-reference.mjs'

const root=join(resolve(process.argv[2]??''),'experiments/durable-follow-up')
const fromRoot=p=>import(pathToFileURL(join(root,p)).href)
const {compileNamespaceSourceMapping}=await fromRoot('linked-source-manifest.mjs')
const {createLinkedModuleStepper,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await fromRoot('linked-module-envelope.mjs')
const fixture=join(root,'lexical-callable-fixtures/retained-reply')
const entry='./entry.mjs', owner='./producer.mjs'
const sources=Object.fromEntries([entry,owner,'./barrel.mjs','./side.mjs'].map(f=>[f,readFileSync(join(fixture,f),'utf8')]))
const parsed=parseClosureSource(sources[owner])
const side=/^observe\(([0-9]+)\)\s*$/.exec(sources['./side.mjs'])
assert(side)
const markers=[parsed.initial,Number(side[1])]
const {envelope}=compileNamespaceSourceMapping(sources,entry)
const exportRead={module:entry,export:'latest',type:'number',cell:entry+':latest'}
const skeleton=['init',parsed.capture,['observe',markers[0],['observe',markers[1],
 ['await',1,['await',2,['return']]]]]]
const code=lower(skeleton)
const abstract=queue=>{
 const model=executeSource(skeleton,null,1,queue)
 assert.deepEqual(executeTarget(code,[],1,queue),model)
 return model
}
const encode=replies=>replies.map(([site,occurrence,value])=>({owner,site,occurrence,fulfilled:true,value}))
function actual(receipts){
 const fixtureReplies=encode(receipts)
 const options={exportRead,fixtureReplies}
 const runner=createLinkedModuleStepper(envelope,options), records=[]
 for(let i=0;i<24;i++){
  const row=runner.step()
  if(!row)break
  assert(i<23)
  records.push(row)
 }
 return {runner,records,options,fixtureReplies}
}
for(const second of [1,2]){
 const valid=[[1,1,2],[2,2,second]]
 const {runner,records,options,fixtureReplies}=actual(valid)
 const parsedModel=interpret(parsed.body,fixtureReplies,'',{...parsed,markers,reportCapture:true})
 const shape=abstract(valid)
 const deliveries=records.filter(r=>r.job.kind==='deliver-namespace-fixture')
 assert.deepEqual(deliveries.map(({job})=>[job.site,job.occurrence,job.value]),valid)
 assert(deliveries.every(x=>x.job.url===owner)) // receipt projection is scoped to one preselected owner
 assert.deepEqual(parsedModel.events.map(x=>[x.site,x.occurrence]),valid.map(x=>x.slice(0,2)))
 assert.deepEqual(shape.unused,[])
 assert.deepEqual(shape.stop,['return',second]) // last delivered payload is the abstract return, not product output
 assert.equal(records[0].after.capturedParameters[0].value,parsed.capture)
 const delivered=records.findIndex(r=>r.job.kind==='deliver-namespace-fixture')
 const before=records.slice(0,delivered)
 assert.deepEqual(before.flatMap(r=>r.signals.filter(x=>x.kind==='observe').map(x=>x.value.value)),shape.trace)
 const parked=records.findIndex(r=>r.after.asyncClosureFrames.some(x=>x.nested))
 const witness={format:linkedReplayWitnessFormat,envelope,prefix:records.slice(0,parked+1)}
 const next=replayLinkedModulePrefix(envelope,witness,options).next
 assert.deepEqual([next.job.site,next.job.occurrence,next.job.value],valid[1])
 assert.equal(records[parked].after.cells.find(x=>x.id===exportRead.cell).contents.kind,'uninitialized')
 assert.equal(runner.result().output.value,parsedModel.output)
 assert.notEqual(runner.result().output.value,shape.stop[1])
 for(const wrong of [[2,1,second],[1,2,second]]){
  const stale=[valid[0],wrong], blocked=abstract(stale)
  assert.deepEqual(blocked,{stop:['waiting',2,2],trace:markers,unused:[wrong]})
  // Real receiver rejects incompatible scripted tape in constructor. No
  // valid runner/checkpoint or observable first-prefix receipt is returned.
  assert.throws(()=>actual(stale),/fixture replies|inactive or stale/)
 }
 // Exact genuine equal-payload earlier delivery cannot replace later job.
 if(second===2){
  const full={format:linkedReplayWitnessFormat,envelope,prefix:structuredClone(records)}
  const rows=full.prefix.filter(r=>r.job.kind==='deliver-namespace-fixture')
  assert.equal(rows[0].job.value,rows[1].job.value)
  rows[1].job=structuredClone(rows[0].job)
  assert.throws(()=>replayLinkedModulePrefix(envelope,full,options),/prefix mismatch/)
 }
}
console.log('2 canonical success tapes; 4 abstract-held vs canonical-preflight refusal controls; 1 same-value replay substitution refused')
