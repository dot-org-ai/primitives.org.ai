import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=resolve(process.argv[2],'experiments/durable-follow-up')
const load=name=>import(pathToFileURL(resolve(dir,name)))
const {lowerPause}=await load('portable-pause.mjs')
const {startSteppedPauseFunction:start,resumeSteppedPauseFunction:resume,bigIntValueReplyFormat:format}=await load('portable-step-state.mjs')
const tag={kind:'bigint',value:'0'}
const enc=v=>typeof v==='bigint'?{kind:'bigint',value:String(v)}:v
const native=[
 [ '??', async p=>(await p('a'))??(await p('b')) ],
 [ '&&', async p=>(await p('a'))&&(await p('b')) ],
 [ '||', async p=>(await p('a'))||(await p('b')) ],
 [ '===', async p=>(await p('a'))===(await p('b')) ],
]
for(const [op,run] of native){
 const plan=lowerPause(`export async function run(cell){return (await pauseBigIntValue('a')) ${op} (await pauseBigIntValue('b'));}`,{functionPort:true,settledAwait:true})
 const visits=[]
 const expected=enc(await run(async label=>{visits.push(label);return label==='a'?0n:0}))
 const first=start(plan,0)
 const send=(edge,type,value)=>resume(plan,structuredClone(edge.checkpoint),{format,kind:'resolve',step:edge.step,type,value})
 assert.throws(()=>resume(plan,structuredClone(first.checkpoint),{format,kind:'resolve',step:first.step,type:'bigint'}),/Outside/)
 const labels=[first.label]
 let out=send(first,'bigint',tag)
 if(out.kind==='pause'){labels.push(out.label);out=send(out,'number',0)}
 assert.deepEqual(labels,visits)
 assert.deepEqual(out.result.value,expected)
}
console.log('0n is falsy (&& keeps it, || visits right), non-nullish, and not strictly equal to Number zero')
