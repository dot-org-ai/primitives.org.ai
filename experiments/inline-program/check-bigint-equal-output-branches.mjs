import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=resolve(process.argv[2],'experiments/durable-follow-up')
const load=name=>import(pathToFileURL(resolve(dir,name)))
const {lowerPause}=await load('portable-pause.mjs')
const {startSteppedPauseFunction:start,resumeSteppedPauseFunction:resume,bigIntValueReplyFormat:format}=await load('portable-step-state.mjs')
const enc=value=>typeof value==='bigint'?{kind:'bigint',value:String(value)}:value
const plan=lowerPause("export async function run(cell){return (await pauseBigIntValue('a')) || (await pauseBigIntValue('b'));}",{functionPort:true,settledAwait:true})
const large=9007199254740993n
for(const left of [large,0n,0]){
 const trace=[]
 const p=async side=>{trace.push(side);return side==='a'?left:large}
 const expected=(await p('a'))||(await p('b'))
 const first=start(plan,0), visited=[first.label]
 const send=(edge,value)=>resume(plan,structuredClone(edge.checkpoint),{format,kind:'resolve',step:edge.step,type:typeof value,value:enc(value)})
 let out=send(first,left)
 assert.equal(trace.length,left===large?1:2)
 // A zero decimal tag and a numeric zero differ even when both visit the RHS.
 if(out.kind==='pause'){
   assert.deepEqual(out.checkpoint.replies[0].value,enc(left))
   assert.equal(out.checkpoint.replies[0].type,typeof left)
   visited.push(out.label);out=send(out,large)
 }
 assert.deepEqual(visited,trace)
 assert.deepEqual(out.result.value,enc(expected))
 assert.deepEqual(out.result.value,enc(large))
}
console.log('All branches yield the same BigInt tag; visits and BigInt-zero/Number-zero journals remain distinct')
