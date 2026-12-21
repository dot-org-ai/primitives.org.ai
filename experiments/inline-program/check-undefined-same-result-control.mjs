import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const dir = resolve(process.argv[2], 'experiments/durable-follow-up')
const load = name => import(pathToFileURL(resolve(dir, name)))
const { lowerPause } = await load('portable-pause.mjs')
const { valueReplyFormat, startSteppedPauseFunction: start, resumeSteppedPauseFunction: resume } = await load('portable-step-state.mjs')
const plan = lowerPause("export async function run(cell){return (await pauseValue('left')) ?? (await pauseValue('right'));}", {functionPort: true, settledAwait: true})
const expected = {result:{kind:'return',value:false},observations:[]}
for (const [type,value] of [['boolean',false], ['undefined',{kind:'undefined'}], ['null',null]]) {
  const left = start(plan, 0)
  const reply = {format:valueReplyFormat,kind:'resolve',step:left.step,type,value}
  const nativeTrace = []
  const native = async () => {
    const pause = async (label, scalar) => { nativeTrace.push(label); return scalar }
    return (await pause('left',type === 'undefined' ? undefined : value)) ?? (await pause('right',false))
  }
  assert.equal(await native(),false)
  const actualTrace = [left.label]
  const from = (edge, record) => resume(plan, structuredClone(edge.checkpoint), record)
  const {value: ignored, ...missing} = reply
  assert.throws(() => from(left,missing), /Outside/)
  assert.throws(() => from(left,{...missing,type:'undefined',value:null}), /Outside/)
  let out = from(left,reply)
  if (out.kind === 'pause') {
    actualTrace.push(out.label)
    assert.deepEqual(out.checkpoint.replies,[reply])
    out = from(out,{...reply,step:out.step,type:'boolean',value:false})
  }
  assert.deepEqual(out,expected)
  assert.deepEqual(actualTrace,nativeTrace)
}
console.log('Matched false with one or two actual visits; undefined and null use distinct journal representations')
