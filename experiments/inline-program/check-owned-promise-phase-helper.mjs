import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {certificate,checkCertificate,completionProjection} from './check-composed-promise-completion.mjs'
const base=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {resolveOwnedThenable,runOwnedPromiseExecutor}=await import(new URL('owned-thenable.mjs',base))
const {createOwnedPromisePhases}=await import(new URL('owned-promise-phases.mjs',base))
const actions=['observe','resolve','reject','throw'].flatMap(op=>[0,42].map(v=>[op,v]))
function* tapes(length,prior=[]){
  if(!length){yield prior;return}
  for(const op of actions)yield* tapes(length-1,[...prior,op])
}
const flatten=ops=>{
  const stop=ops.findIndex(x=>x[0]==='throw')
  return (stop===-1?ops:ops.slice(0,stop+1)).map(([op,v])=>op==='observe'?[op]:[op,v])
}
function payload(expected){return {fulfilled:expected.tag==='return',scalar:expected.value}}
let compared=0
for(let n=1;n<=3;n++)for(const ops of tapes(n)){
  const first=ops.find(([op])=>op!=='observe')
  if(!first)continue
  const tape=[...flatten(ops),['end'],['publish']]
  const certificateResult=checkCertificate('executor',certificate('executor',tape))
  const observations=[], expectedObs=(ops.findIndex(x=>x[0]==='throw')<0?ops:
    ops.slice(0,ops.findIndex(x=>x[0]==='throw')+1)).filter(([op])=>op==='observe').map(([,v])=>v)
  assert.deepEqual(runOwnedPromiseExecutor(ops,x=>observations.push(x)),payload(certificateResult.returned))
  assert.deepEqual(observations,expectedObs)
  for(const flavor of ['bare','await']){
    const phases=createOwnedPromisePhases(),evaluator={}, other={},slot=0
    const frame=flavor==='await'?['catch','return-await',50,1]:null
    const observation=[]
    const recipe=resolveOwnedThenable([7,ops],v=>observation.push(v))
    assert.deepEqual(phases.capture(evaluator,slot,recipe,frame),{kind:'invoke'})
    assert.throws(()=>phases.invoke(other,slot,()=>{}),/lost its captured method/)
    assert.throws(()=>phases.invoke(evaluator,slot+1,()=>{}),/lost its captured method/)
    assert.deepEqual(phases.pendingCatchSlots(evaluator),frame?[slot]:[])
    const phase=phases.invoke(evaluator,slot,x=>observation.push(x))
    assert.deepEqual(phase,{kind:frame?'resume':'settled',...payload(certificateResult.returned)})
    const abstract=checkCertificate(flavor,certificate(flavor,[['get','callable'],['body'],...flatten(ops),['end'],
      ...(frame?[['resume']]:[]),['publish']]))
    assert.throws(()=>phases.invoke(evaluator,slot,()=>{}),/lost its captured method/)
    const output=frame?phases.resume(evaluator,slot,phase.fulfilled,phase.scalar,x=>observation.push(x)):payload(certificateResult.returned)
    assert.deepEqual(output,payload(abstract.returned))
    const withCatch=frame&&!phase.fulfilled?[...expectedObs,50]:expectedObs
    assert.deepEqual(observation,withCatch)
    assert.deepEqual(phases.pendingCatchSlots(evaluator),[])
    if(frame)assert.throws(()=>phases.resume(evaluator,slot,phase.fulfilled,phase.scalar,()=>{}),/lost its active frame/)
  }
  compared+=3
}
for(const reason of [0,42]){
  const phases=createOwnedPromisePhases(),a={},b={},frame=['catch','return-await',50,1],obs=[]
  const bad=resolveOwnedThenable([7,['get-then',[['observe','this-value'],['throw',reason]]]],x=>obs.push(x),true)
  assert.deepEqual(phases.capture(a,0,bad,frame),{kind:'resume',fulfilled:false,scalar:reason})
  assert.deepEqual(phases.capture(a,1,bad,null),{kind:'settled',fulfilled:false,scalar:reason})
  assert.deepEqual(phases.pendingCatchSlots(a),[0])
  assert.throws(()=>phases.resume(b,0,false,reason,()=>{}),/lost its active frame/)
  assert.throws(()=>phases.resume(a,1,false,reason,()=>{}),/lost its active frame/)
  assert.deepEqual(phases.resume(a,0,false,reason,x=>obs.push(x)),payload(completionProjection('await',{tag:'throw',value:reason},1)))
  assert.deepEqual(obs,[7,50])
}
console.log(compared+' exact resolution helper words; separate owner/slot/consumption controls under selected finite domain')
