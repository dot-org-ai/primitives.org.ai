import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=resolve(process.argv[2],'experiments/durable-follow-up')
const load=name=>import(pathToFileURL(resolve(dir,name)))
const {compileNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {createLinkedModuleStepper,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await load('linked-module-envelope.mjs')
const entry='./entry.mjs',owner='./producer.mjs'
const sources=Object.fromEntries(['entry','producer','barrel','side'].map(name=>['./'+name+'.mjs',
  readFileSync(resolve(dir,`lexical-callable-fixtures/iteration-await/${name}.mjs`),'utf8')]))
const {envelope}=compileNamespaceSourceMapping(sources,entry)
const fixtureReplies=[1,2].map(occurrence=>({owner,site:1,occurrence,fulfilled:true,value:2}))
const options={fixtureReplies,exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const machine=createLinkedModuleStepper(envelope,options), records=[]
for(let i=0;i<64;i++){const step=machine.step();if(!step)break;records.push(step)}
const idx=records.flatMap((row,i)=>row.signals.some(s=>s.kind==='allocate-nested-callable')?[i]:[])
assert.equal(idx.length,2)
const frame=row=>row.after.asyncClosureFrames[0]
const old=frame(records[idx[0]]), current=frame(records[idx[1]])
assert.equal(old.site,current.site)
assert.notEqual(old.occurrence,current.occurrence)
assert.deepEqual([old.nested.value,current.nested.value],[0,1])
const witness={format:linkedReplayWitnessFormat,envelope,prefix:records.slice(0,idx[1]+1)}
assert.equal(replayLinkedModulePrefix(envelope,witness,options).result,null)
const stale=structuredClone(witness), target=frame(stale.prefix.at(-1))
target.nested=structuredClone(old.nested)
assert.equal(target.occurrence,current.occurrence)
assert.throws(()=>replayLinkedModulePrefix(envelope,stale,options),/prefix mismatch/)
const readValues=[]
const native=async()=>{
 let total=2
 for(let i=0;i<2;i++){
   const read=()=>i
   const reply=await Promise.resolve(2)
   readValues.push(read())
   total=total+read()+reply
 }
 return 7+total
}
assert.equal(machine.result().output.value,await native())
assert.deepEqual(records.flatMap(r=>r.signals.filter(s=>s.kind==='invoke-iteration-callable').map(s=>s.value)),readValues)
console.log('Same site and reply payload do not make a stale lexical callable current')
