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
  readFileSync(resolve(dir,`lexical-callable-fixtures/iteration-var-await/${name}.mjs`),'utf8')]))
const native=async shared=>{
 let a,b
 if(shared){for(var i=0;i<2;i++){if(i===0)a=()=>i;else b=()=>i}}
 else {for(let i=0;i<2;i++){if(i===0)a=()=>i;else b=()=>i}}
 await Promise.resolve()
 return [a(),b()]
}
const expected=[],prepared=[]
for(const shared of [true,false]){
 const same=shared?sources:{...sources,[owner]:sources[owner].replace('for (var i','for (let i')}
 const {envelope}=compileNamespaceSourceMapping(same,entry)
 const options={exportRead:{module:entry,export:'latest',cell:entry+':latest',type:'number'},
   fixtureReplies:[{owner,site:1,occurrence:1,fulfilled:true,value:3}]}
 const m=createLinkedModuleStepper(envelope,options), records=[]
 for(let i=0;i<64;i++){const row=m.step();if(!row)break;records.push(row)}
 const reads=records.flatMap(r=>r.signals.filter(s=>s.kind==='invoke-iteration-callable').map(s=>s.value))
 assert.deepEqual(reads,await native(shared))
 expected.push(reads)
 const index=records.findIndex(r=>r.signals.filter(s=>s.kind==='allocate-nested-callable').length===2)
 prepared.push({envelope,options,prefix:records.slice(0,index+1)})
}
assert.deepEqual(expected,[[2,2],[0,1]])
for(const i of [0,1]){
 const frame=p=>p.at(-1).after.asyncClosureFrames[0]
 const own=prepared[i],other=prepared[1-i]
 const witness={format:linkedReplayWitnessFormat,envelope:own.envelope,prefix:structuredClone(own.prefix)}
 assert.equal(replayLinkedModulePrefix(own.envelope,witness,own.options).result,null)
 frame(witness.prefix).nestedPair=structuredClone(frame(other.prefix).nestedPair)
 assert.throws(()=>replayLinkedModulePrefix(own.envelope,witness,own.options),/prefix mismatch/)
}
console.log('Native var captures [2,2], let [0,1]; genuine sibling plan captures are not interchangeable')
