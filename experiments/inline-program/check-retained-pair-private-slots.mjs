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
  readFileSync(resolve(dir,`lexical-callable-fixtures/iteration-pair-await/${name}.mjs`),'utf8')]))
const {envelope}=compileNamespaceSourceMapping(sources,entry)
for(const fulfilled of [true,false]){
 const options={exportRead:{module:entry,export:'latest',cell:entry+':latest',type:'number'},
  fixtureReplies:[{owner,site:1,occurrence:1,fulfilled,...(fulfilled?{value:2}:{})}]}
 const m=createLinkedModuleStepper(envelope,options), records=[]
 for(let i=0;i<64;i++){const row=m.step();if(!row)break;records.push(row)}
 const index=records.findIndex(r=>r.signals.filter(s=>s.kind==='allocate-nested-callable').length===2)
 const witness={format:linkedReplayWitnessFormat,envelope,prefix:records.slice(0,index+1)}
 const correct=replayLinkedModulePrefix(envelope,witness,options)
 assert.equal(correct.result,null)
 const wrong=structuredClone(witness)
 const frame=wrong.prefix.at(-1).after.asyncClosureFrames[0]
 const slots=frame.nestedPair
 assert.deepEqual(slots.map(s=>s.value),[0,1])
 ;[slots[0].value,slots[1].value]=[slots[1].value,slots[0].value]
 assert.throws(()=>replayLinkedModulePrefix(envelope,wrong,options),/prefix mismatch/)
 const read=records.flatMap(r=>r.signals.filter(s=>s.kind==='invoke-iteration-callable').map(s=>s.value))
 assert.deepEqual(read,fulfilled?[0,1]:[])
 assert.equal(Boolean(m.result().output),fulfilled)
}
console.log('Same await and names with genuine sibling values swapped fail exact replay, including rejecting path')
