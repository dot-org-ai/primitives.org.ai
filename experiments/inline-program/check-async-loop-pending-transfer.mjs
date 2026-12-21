import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const dir=resolve(process.argv[2],'experiments/durable-follow-up')
const load=name=>import(pathToFileURL(resolve(dir,name)))
const {compileNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {createLinkedModuleStepper,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await load('linked-module-envelope.mjs')
const entry='./entry.mjs',owner='./producer.mjs'
const run=mode=>{
  const sources=Object.fromEntries(['entry','producer','barrel','side'].map(name=>['./'+name+'.mjs',
    readFileSync(resolve(dir,'lexical-callable-fixtures/labeled-loop-finally',name+(name==='producer'&&mode==='continue'?'-continue':'')+'.mjs'),'utf8')]))
  const {envelope}=compileNamespaceSourceMapping(sources,entry)
  const exportRead={module:entry,export:'latest',type:'number',cell:entry+':latest'}
  const fixtureReplies=[2,3,1,4,5,6].slice(0,mode==='continue'?6:4).map((value,i)=>
    ({owner,occurrence:i+1,site:i%2+1,fulfilled:true,value}))
  const options={exportRead,fixtureReplies}
  const machine=createLinkedModuleStepper(envelope,options), records=[]
  for(let i=0;i<64;i++){const row=machine.step();if(!row)break;records.push(row)}
  return {envelope,options,records,result:machine.result()}
}
const rival=run('continue')
const origin=run('break')
const state=(r,idx)=>r.records[idx].after.asyncClosureFrames[0]
const good=state(origin,6),foreign=state(rival,6)
assert.deepEqual([good.site,good.occurrence,good.iteration],[foreign.site,foreign.occurrence,foreign.iteration])
assert.deepEqual([good.bodyCompletion.kind,foreign.bodyCompletion.kind],['break','continue'])
assert.equal(good.bodyCompletion.target,foreign.bodyCompletion.target)
for(const [own,other] of [[origin,rival],[rival,origin]]){
  const witness={format:linkedReplayWitnessFormat,envelope:own.envelope,prefix:own.records.slice(0,7)}
  const verified=replayLinkedModulePrefix(own.envelope,witness,own.options)
  assert.deepEqual(verified.next,own.records[7])
  assert.equal(verified.result,null)
  const substituted=structuredClone(witness)
  substituted.prefix[6].after.asyncClosureFrames[0].bodyCompletion=structuredClone(state(other,6).bodyCompletion)
  assert.throws(()=>replayLinkedModulePrefix(own.envelope,substituted,own.options),/prefix mismatch/)
  const stale=structuredClone(witness)
  const earlier=own.records.slice(0,6).map(r=>r.after.asyncClosureFrames[0]).find(f=>f?.site===good.site)
  assert(earlier&&earlier.occurrence!==good.occurrence)
  stale.prefix[6].after.asyncClosureFrames[0]=structuredClone(earlier)
  assert.throws(()=>replayLinkedModulePrefix(own.envelope,stale,own.options),/prefix mismatch/)
}
console.log('Authentic pending controls cannot cross plans or replace a later same-site occurrence')
