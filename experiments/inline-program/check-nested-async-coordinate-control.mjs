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
  readFileSync(resolve(dir,`lexical-callable-fixtures/nested-async-labels/${name}.mjs`),'utf8')]))
const {envelope}=compileNamespaceSourceMapping(sources,entry)
const exportRead={module:entry,export:'latest',type:'number',cell:entry+':latest'}
const fixtureReplies=Array.from({length:8},(_,i)=>({owner,occurrence:i+1,site:i%2+1,fulfilled:true,value:1}))
const options={exportRead,fixtureReplies},machine=createLinkedModuleStepper(envelope,options),records=[]
for(let i=0;i<64;i++){const r=machine.step();if(!r)break;records.push(r)}
const found=records.map((r,index)=>[r,index]).filter(([r])=>r.signals.some(s=>s.kind==='enter-loop-finally'))
const frame=r=>r.after.asyncClosureFrames[0]
assert.deepEqual(found.map(([r])=>[frame(r).site,frame(r).outerIteration,frame(r).iteration,frame(r).bodyCompletion.target]),
  [[2,1,1,'inner'],[2,1,2,'inner'],[2,2,1,'inner'],[2,2,2,'inner']])
const earlier=frame(found[0][0]),[current,index]=found[3]
const actual=frame(current)
assert.equal(actual.bodyCompletion.kind,'continue')
assert.equal(earlier.bodyCompletion.kind,'continue')
const witness={format:linkedReplayWitnessFormat,envelope,prefix:records.slice(0,index+1)}
const replay=replayLinkedModulePrefix(envelope,witness,options)
assert.equal(replay.result,null)
assert.deepEqual(replay.next,records[index+1])
const swapped=structuredClone(witness), changed=frame(swapped.prefix[index])
changed.outerIteration=earlier.outerIteration
changed.iteration=earlier.iteration
assert.equal(changed.site,actual.site)
assert.equal(changed.occurrence,actual.occurrence)
assert.deepEqual(changed.bodyCompletion,actual.bodyCompletion)
assert.throws(()=>replayLinkedModulePrefix(envelope,swapped,options),/prefix mismatch/)
assert.equal(machine.result().output.value,14)
console.log('Same site, occurrence, target and completion cannot borrow earlier lexical coordinates')
