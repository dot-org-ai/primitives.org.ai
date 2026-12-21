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
  readFileSync(resolve(dir,`lexical-callable-fixtures/function-capture-recovery/${name}.mjs`),'utf8')]))
sources[entry]=sources[entry].replace('value = n + 3','value = n + 1').replace('value + 5','value + 7')
 .replace('observe(f(0))','observe(11)\nobserve(f(0))')
const {envelope}=compileNamespaceSourceMapping(sources,entry)
const options={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const m=createLinkedModuleStepper(envelope,options)
const calls=[], indexed=[], records=[]
for(let steps=0;steps<64;steps++){
 const row=m.step()
 if(!row)break
 records.push(row)
 for(const [j,s] of row.signals.entries())if(s.kind==='bounded-ordinary-call'){calls.push(s.events);indexed.push([records.length-1,j])}
}
const trace=[9,11]
const f=n=>{
 let first=0
 try{first=helper()}catch(e){assert.equal(e.name,'ReferenceError');trace.push(n)}
 let value=n;value=n+1
 function helper(){trace.push(value);return value+7}
 return first+helper()
}
trace.push(f(0));const latest=f(3)
const result=m.result()
assert.deepEqual(result.trace.map(([,v])=>v),trace)
assert.deepEqual(trace,[9,11,0,1,8,3,4])
assert.equal(result.output.value,latest)
assert.equal(latest,11)
for(const [index,n] of [0,3].entries()){
 const events=calls[index]
 const helper=entry+':f#helper'
 assert.deepEqual(events.filter(([op])=>op==='instantiate-local-function'),
   [['instantiate-local-function',entry+':f','helper']])
 const helperEntries=events.flatMap(([op,id],i)=>op==='enter'&&id===helper?[i]:[])
 const [currentRow,signal]=indexed[index], altered=structuredClone(records)
 altered[currentRow].signals[signal].events[helperEntries[0]]=structuredClone(events[helperEntries[1]])
 assert.throws(()=>replayLinkedModulePrefix(envelope,{format:linkedReplayWitnessFormat,envelope,prefix:altered},options),/prefix mismatch/)
 assert.deepEqual(events.filter(([op,id])=>id===helper&&['enter','return','throw-captured-reference-error'].includes(op)),[
  ['enter',helper,{kind:'uninitialized-capture',binding:'value'}],
  ['throw-captured-reference-error',helper,'value'],
  ['enter',helper,n+1],['return',helper,n+8],
 ])
 assert.deepEqual(events.filter(([op])=>['catch-captured-reference-error','initialize-local','set-local'].includes(op)).map(e=>[e[0],...e.slice(2)]),[
  ['catch-captured-reference-error','value'],['initialize-local','value',n],['set-local','value',n,n+1],
 ])
}
console.log('Prior effects persist; of two entries into the same helper only the initialized entry returns')
