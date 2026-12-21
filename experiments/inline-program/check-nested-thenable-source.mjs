import assert from 'node:assert/strict'

// Independent finite trace relation: outer latch selects adoption, not terminal
// fulfillment. Only the inner record supplies terminal data after adoption.
export function nestedProjection(mode, scalar) {
  const trace=['outer:get','after-resolve','outer:call','inner:get','outer:after-resolve','outer:reject','outer:throw','pulse']
  if(mode==='getter-error')return {trace:[...trace,'settled:reject'],settled:['reject',scalar]}
  if(mode==='noncallable')return {trace:[...trace,'settled:fulfill'],settled:['fulfill','inner-object']}
  return {trace:[...trace,'inner:call','inner:'+mode,'inner:opposite','inner:throw',
    mode==='resolve'?'settled:fulfill':'settled:reject'],settled:[mode==='resolve'?'fulfill':'reject',scalar]}
}
async function native(mode,scalar){
  const trace=[]
  let outerReads=0,innerReads=0,innerCalls=0
  const inner={get then(){
    innerReads++;trace.push('inner:get')
    if(mode==='getter-error')throw scalar
    if(mode==='noncallable')return 0
    return function(resolve,reject){
      assert.equal(this,inner)
      innerCalls++;trace.push('inner:call','inner:'+mode)
      if(mode==='resolve')resolve(scalar);else reject(scalar)
      trace.push('inner:opposite')
      if(mode==='resolve')reject(99);else resolve(99)
      trace.push('inner:throw');throw 98
    }
  }}
  const outer={get then(){
    outerReads++;trace.push('outer:get')
    return function(resolve,reject){
      assert.equal(this,outer)
      trace.push('outer:call')
      resolve(inner)
      trace.push('outer:after-resolve','outer:reject');reject(97)
      trace.push('outer:throw');throw 96
    }
  }}
  const p=Promise.resolve(outer)
  assert.deepEqual([outerReads,innerReads,innerCalls],[1,0,0])
  trace.push('after-resolve')
  const q=p.then(v=>{trace.push('settled:fulfill');return ['fulfill',v===inner?'inner-object':v]},
    e=>{trace.push('settled:reject');return ['reject',e]})
  queueMicrotask(()=>trace.push('pulse'))
  const settled=await q
  assert.deepEqual([outerReads,innerReads,innerCalls],[1,1,Number(['resolve','reject'].includes(mode))])
  return {trace,settled}
}
if(process.argv[1]?.endsWith('/check-nested-thenable-source.mjs')){
  for(const mode of ['resolve','reject','getter-error','noncallable']){
    for(const scalar of [0,42])assert.deepEqual(await native(mode,scalar),nestedProjection(mode,scalar))
  }
  assert.deepEqual(nestedProjection('reject',42).settled,nestedProjection('getter-error',42).settled)
  assert.notDeepEqual(nestedProjection('reject',42).trace,nestedProjection('getter-error',42).trace)
  console.log('8 authored nested thenable controls: adoption latch, distinct Get/call phases, active pulse, no outer override')
}
