import assert from 'node:assert/strict'
import {cursorStep} from './check-live-cursor-await-source.mjs'

// Independent restricted source projection. Only ordinary own Array data,
// one syntactic await, one guarded write, optional breaks, no close hook.
export function forOfSourceModel({initial,awaitSite,rejectItem,rejectReason,fulfilled,preBreak,postBreak,writeWhen,writeIndex,writeValue}){
  const owner='entry', target='rows', heap=new Map([[target,{length:initial.length,slots:Object.fromEntries(initial.entries())}]])
  let c={owner,target,index:0,ordinal:1,done:false}, reason,completed='exhausted'
  const read=[],awakes=[],trace=[],writes=[]
  for(;;){
    const next=cursorStep(c,heap,owner,c.ordinal)
    c=next.cursor
    if(next.event.done)break
    const item=next.event.value
    read.push({index:c.index-1,value:item});trace.push(item)
    if(item===preBreak){completed='break';break}
    const accepted=item!==rejectItem
    awakes.push({site:awaitSite,occurrence:c.ordinal,index:c.index,fulfilled:accepted,scalar:accepted?fulfilled:rejectReason})
    if(!accepted){reason=rejectReason;completed=null;break}
    c.ordinal++
    if(item===writeWhen){heap.get(target).slots[writeIndex]=writeValue;writes.push([String(writeIndex),writeValue])}
    if(item===postBreak){completed='break';break}
  }
  const output=completed===null?undefined:heap.get(target).slots[1]
  if(output!==undefined)trace.push(output)
  return {read,awakes,trace,writes,reason,completed,output}
}

export function checkVisitTape(expected,submitted){
  assert.deepEqual(submitted,expected.awakes)
  for(const [i,row] of submitted.entries()){
    assert.equal(row.occurrence,i+1)
    assert(i===submitted.length-1||row.fulfilled)
  }
}
if(process.argv[1]?.endsWith('/check-array-for-of-intrinsic-model.mjs')){
  const common={initial:[5,8,99],awaitSite:1,rejectItem:0,rejectReason:42,fulfilled:11,writeWhen:5,writeIndex:1,writeValue:9}
  for(const [scenario,awaits,reads] of [
    [{...common,preBreak:5},0,[5]],[{...common,postBreak:9},2,[5,9]],
    [{...common,rejectItem:9,postBreak:9},2,[5,9]],[common,3,[5,9,99]]]){
    const model=forOfSourceModel(scenario)
    assert.equal(model.awakes.length,awaits);assert.deepEqual(model.read.map(r=>r.value),reads)
    checkVisitTape(model,model.awakes)
    assert.throws(()=>checkVisitTape(model,[...model.awakes,{site:1,occurrence:99}]))
    if(awaits>1)assert.throws(()=>checkVisitTape(model,[...model.awakes].reverse()))
  }
  console.log('4 bounded source loop routes, 7 invalid repeated-site certificates')
}
