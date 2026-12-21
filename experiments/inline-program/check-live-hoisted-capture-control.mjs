import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=resolve(process.argv[2],'experiments/durable-follow-up')
const load=name=>import(pathToFileURL(resolve(dir,name)))
const {compileNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {createLinkedModuleStepper,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await load('linked-module-envelope.mjs')
const entry='./entry.mjs'
const sources=Object.fromEntries(['entry','side'].map(name=>['./'+name+'.mjs',
  readFileSync(resolve(dir,`lexical-callable-fixtures/function-live/${name}.mjs`),'utf8')]))
const outcomes=[]
for(const [delta,base,observed] of [[3,5,true],[1,6,true],[3,5,false]]){
 let text=sources[entry].replace('value = n + 3',`value = n + ${delta}`).replace('return value + 5',`return value + ${base}`)
 if(!observed)text=text.replace('    observe(value)\n','')
 const {envelope}=compileNamespaceSourceMapping({...sources,[entry]:text},entry)
 const options={exportRead:{module:entry,export:'latest',cell:entry+':latest',type:'number'}}
 const machine=createLinkedModuleStepper(envelope,options), records=[]
 for(let i=0;i<64;i++){const r=machine.step();if(!r)break;records.push(r)}
 const trace=[9]
 const f=n=>{let value=n;const first=helper();value=n+delta;function helper(){if(observed)trace.push(value);return value+base}return first+helper()}
 trace.push(f(0));const latest=f(3)
 const got=machine.result()
 assert.deepEqual(got.trace.map(([,v])=>v),trace)
 assert.equal(got.output.value,latest)
 const rows=records.flatMap((r,i)=>r.signals.flatMap((s,j)=>s.kind==='bounded-ordinary-call'?[[i,j,s]]:[]))
 assert.equal(rows.length,2)
 const findRead=events=>events.findIndex(([op,id])=>op==='enter'&&id.endsWith('#helper'))
 const earlier=rows[0][2].events[findRead(rows[0][2].events)]
 const [index,signal,call]=rows[1]
 const current=findRead(call.events)
 assert.notDeepEqual(earlier,call.events[current])
 const wrong=structuredClone(records)
 wrong[index].signals[signal].events[current]=structuredClone(earlier)
 assert.throws(()=>replayLinkedModulePrefix(envelope,{format:linkedReplayWitnessFormat,envelope,prefix:wrong},options),/prefix mismatch/)
 outcomes.push({latest,trace})
}
assert.deepEqual(outcomes.map(s=>s.latest),[19,19,19])
assert.deepEqual(outcomes.map(s=>s.trace),[[9,0,3,13,3,6],[9,0,1,13,3,4],[9,13]])
console.log('Same outputs with distinct live writes and observation projection; genuine previous-call read cannot replace current read')
