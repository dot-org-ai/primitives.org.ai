import assert from 'node:assert/strict'
import {completionAfterCleanup} from './check-loop-finally-await-source.mjs'
const latch=()=>{
  let open
  const promise=new Promise(r=>{open=r})
  return {promise,open}
}
const completion=(kind,reason)=>kind==='throw'?{kind,reason}:{kind}
export function nestedFinallyRelation({pending,inner,outerReject}){
  const original=completion(pending,42), innerOutcome=completion(inner,43)
  const selected=completionAfterCleanup(original,innerOutcome)
  const final=completionAfterCleanup(selected,outerReject?completion('throw',44):completion('normal'))
  const trace=['visit:5','inner:enter','inner:exit','outer:enter',...(outerReject?[]:['outer:exit'])]
  if(final.kind==='normal')trace.push('body:suffix')
  if(final.kind==='normal'||final.kind==='continue')trace.push('visit:8')
  if(final.kind!=='throw')trace.push('publish')
  return {selected,final,trace,result:final.kind==='throw'?{reason:final.reason}:{output:17}}
}
async function run(plan){
  const trace=[], innerStarted=latch(), outerStarted=latch(), innerGate=latch(),outerGate=latch()
  let done=false
  async function authored(){
    try{
      for(const x of [5,8]){
        trace.push('visit:'+x)
        if(x===8)break
        try{
          try{
            if(plan.pending==='break')break
            if(plan.pending==='continue')continue
            if(plan.pending==='throw')throw 42
          }finally{
            trace.push('inner:enter');innerStarted.open()
            await innerGate.promise
            trace.push('inner:exit')
            if(plan.inner==='break')break
            if(plan.inner==='continue')continue
            if(plan.inner==='throw')throw 43
          }
        }finally{
          trace.push('outer:enter');outerStarted.open()
          const result=await outerGate.promise
          if(result==='reject')throw 44
          trace.push('outer:exit')
        }
        trace.push('body:suffix')
      }
      trace.push('publish')
      return {output:17}
    }catch(reason){return {reason}}
  }
  const result=authored().then(r=>{done=true;return r})
  await innerStarted.promise
  await Promise.resolve()
  assert.deepEqual(trace,['visit:5','inner:enter']);assert(!done)
  innerGate.open()
  await outerStarted.promise
  await Promise.resolve()
  assert.deepEqual(trace,['visit:5','inner:enter','inner:exit','outer:enter']);assert(!done)
  outerGate.open(plan.outerReject?'reject':'fulfill')
  const outcome=await result
  return {trace,result:outcome}
}
if(process.argv[1]?.endsWith('/check-nested-finally-source.mjs')){
  let total=0
  for(const pending of ['normal','break','continue','throw'])for(const inner of ['normal','break','continue','throw']){
    for(const outerReject of [false,true]){
      const plan={pending,inner,outerReject}, {trace,result}=nestedFinallyRelation(plan)
      assert.deepEqual(await run(plan),{trace,result});total++
    }
  }
  const a=nestedFinallyRelation({pending:'throw',inner:'continue',outerReject:true})
  const b=nestedFinallyRelation({pending:'break',inner:'normal',outerReject:true})
  assert.deepEqual([a.trace,a.result],[b.trace,b.result])
  assert.notDeepEqual(a.selected,b.selected)
  console.log(total+' native nested cleanup tapes; outer awaited failure can collapse distinct pending states')
}
