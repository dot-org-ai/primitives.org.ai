import assert from 'node:assert/strict'

export function executorRelation(operations){
  let settlement=null
  const observations=[]
  for(const [kind,value] of operations){
    if(kind==='observe'){observations.push(value);continue}
    if(!settlement)settlement={fulfilled:kind==='resolve',value}
    if(kind==='throw')break
  }
  assert(settlement,'outside immediately settling model')
  return {settlement,observations}
}
async function authored(operations,thenable){
  const trace=[]
  function body(resolve,reject){
    assert.equal(typeof resolve,'function');assert.equal(typeof reject,'function')
    trace.push('body')
    for(const [op,value] of operations){
      if(op==='observe')trace.push(value)
      if(op==='resolve')resolve(value)
      if(op==='reject')reject(value)
      if(op==='throw')throw value
    }
  }
  const p=thenable?Promise.resolve({then:body}):new Promise(body)
  trace.push('after-create')
  const q=p.then(value=>{trace.push('reaction');return {fulfilled:true,value}},
    value=>{trace.push('reaction');return {fulfilled:false,value}})
  queueMicrotask(()=>trace.push('pulse'))
  return {settlement:await q,trace}
}
if(process.argv[1]?.endsWith('/check-executor-v-thenable-source.mjs')){
  for(const tape of [
    [['observe',3],['resolve',0],['observe',4],['reject',42],['throw',7]],
    [['observe',3],['reject',0],['observe',4],['resolve',42],['throw',7]],
    [['observe',3],['throw',42],['observe',4],['resolve',0]],
    [['resolve',42],['resolve',0],['observe',4]],
    [['reject',42],['reject',0],['observe',4]],
  ]){
    const model=executorRelation(tape)
    assert.deepEqual(await authored(tape,false),{settlement:model.settlement,
      trace:['body',...model.observations,'after-create','reaction','pulse']})
    assert.deepEqual(await authored(tape,true),{settlement:model.settlement,
      trace:['after-create','body',...model.observations,'pulse','reaction']})
  }
  console.log('10 authored constructor/thenable tapes agree on first-settlement outcome but differ in body and reaction phases')
}
