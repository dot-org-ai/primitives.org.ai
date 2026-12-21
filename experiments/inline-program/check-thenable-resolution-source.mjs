import assert from 'node:assert/strict'

// Hand-authored closed source domain: own getter phase, inert ordered scalar
// callback sequence, a Promise reaction, one microtask pulse. No ambient inputs.
export function expected(getKind,callbacks) {
  let settled=undefined
  const trace=['get','after-resolve']
  if(getKind==='throw') {
    trace.push('reject','pulse')
    settled=['reject',3]
  } else if(getKind==='noncallable'){
    trace.push('fulfill','pulse')
    settled=['fulfill','original-object']
  } else {
    trace.push('call')
    for(const [kind,value] of callbacks){
      trace.push(kind==='throw'?'throw-body':'callback-'+kind)
      if(!settled)settled=[kind==='resolve'?'fulfill':'reject',value]
      if(kind==='throw')break
    }
    trace.push('pulse',settled?.[0])
  }
  return {trace,settled}
}

async function run(getKind,callbacks) {
  const trace=[]
  let reads=0,calls=0
  const value={get then(){
    trace.push('get');reads++
    if(getKind==='throw')throw 3
    if(getKind==='noncallable')return 0
    return function(resolve,reject){
      assert.equal(this,value)
      trace.push('call');calls++
      for(const [kind,x] of callbacks){
        if(kind==='throw'){trace.push('throw-body');throw x}
        trace.push('callback-'+kind)
        ;(kind==='resolve'?resolve:reject)(x)
      }
    }
  }}
  const p=Promise.resolve(value)
  assert.equal(reads,1)
  assert.equal(calls,0)
  trace.push('after-resolve')
  const observed=p.then(v=>{trace.push('fulfill');return ['fulfill',v===value?'original-object':v]},
    e=>{trace.push('reject');return ['reject',e]})
  queueMicrotask(()=>trace.push('pulse'))
  const settled=await observed
  await Promise.resolve()
  assert.equal(reads,1)
  assert.equal(calls,Number(getKind==='callable'))
  return {trace,settled}
}
const tapes=[
  [['resolve',0]],
  [['reject',42]],
  [['resolve',0],['reject',42],['throw',7]],
  [['reject',0],['resolve',42],['throw',7]],
  [['resolve',0],['resolve',42]],
  [['reject',0],['reject',42]],
  [['throw',7],['resolve',42]],
  [['resolve',0],['throw',7],['reject',42]],
]
if(process.argv[1]?.endsWith('/check-thenable-resolution-source.mjs')){
  for(const tape of tapes)assert.deepEqual(await run('callable',tape),expected('callable',tape))
  for(const get of ['throw','noncallable'])assert.deepEqual(await run(get,[]),expected(get,[]))
  assert.deepEqual(expected('callable',tapes[0]).settled,expected('callable',tapes[2]).settled)
  assert.notDeepEqual(expected('callable',tapes[0]).trace,expected('callable',tapes[2]).trace)
  console.log('10 authored thenable controls: sync Get, separate call job, once-only outcome and exact microtask markers')
}
