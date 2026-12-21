import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=resolve(process.argv[2],'experiments/durable-follow-up')
const load=name=>import(pathToFileURL(resolve(dir,name)))
const {lowerPause}=await load('portable-pause.mjs')
const {startSteppedPauseFunction:start,resumeSteppedPauseFunction:resume,exactValueReplyFormat:format}=await load('portable-step-state.mjs')
const plan=lowerPause("export async function run(cell){try{cell=await pauseExactValue('x');observe(cell);await pause('tail');return cell;}finally{observe(cell);}}",{functionPort:true,settledAwait:true})
const first=start(plan,0), raw={format,kind:'resolve',step:first.step}
const via=(reply)=>resume(plan,structuredClone(first.checkpoint),reply)
const tag=value=>({kind:'number-special',value})
assert.throws(()=>via({...raw,type:'number-special'}),/Outside/)
const ground=[[NaN,'number-special',tag('nan')],[-0,'number-special',tag('negative-zero')],[0,'number',0]]
for(const [native,type,value] of ground) {
  const next=via({...raw,type,value})
  assert.equal(next.label,'tail')
  assert.deepEqual(next.checkpoint.tape,[value])
  assert.deepEqual(resume(plan,structuredClone(next.checkpoint),{kind:'resolve',step:next.step,value:0}),{result:{kind:'return',value},observations:[value,value]})
  assert.equal(Object.is(native,-0),type==='number-special'&&value.value==='negative-zero')
}
console.log('Missing is not NaN; signed zero tags remain receiver-observable')
