import assert from 'node:assert/strict'
const gate=()=>{
  let resolve,reject
  const promise=new Promise((a,b)=>{resolve=a;reject=b})
  return {promise,resolve,reject}
}
const tick=fn=>new Promise(resolve=>queueMicrotask(()=>{fn();resolve()}))

// The model records only source-level effects and observed promise settlements.
// Internal language queue transitions are not equated to engine ticks.
export function queuedModel(){
  return [
    ['pulse','before-open','body'],
    ['value',7],
    ['pulse','before-close','cleanup-start'],
    ['return',11],
    ['next-after',undefined],
    ['effects','body','cleanup-start','cleanup-end'],
  ]
}
async function nativeQueued(){
  const body=gate(),cleanup=gate(),effects=[],trace=[]
  async function* gen(){
    effects.push('body')
    try{await body.promise;yield 7;yield 9}
    finally{effects.push('cleanup-start');await cleanup.promise;effects.push('cleanup-end')}
  }
  const i=gen()
  let second,third,first
  const p=i.next().then(r=>{first=r;trace.push(['value',r.value]);return r})
  const q=i.return(11).then(r=>{second=r;trace.push(['return',r.value]);return r})
  const r=i.next().then(o=>{third=o;trace.push(['next-after',o.value]);return o})
  await tick(()=>{
    assert.equal(first,undefined);assert.equal(second,undefined);assert.equal(third,undefined)
    trace.push(['pulse','before-open',...effects])
  })
  body.resolve()
  await p
  await tick(()=>{
    assert.equal(second,undefined);assert.equal(third,undefined)
    assert.deepEqual(effects,['body','cleanup-start'])
    trace.push(['pulse','before-close',effects.at(-1)])
  })
  cleanup.resolve()
  assert.deepEqual(await q,{done:true,value:11})
  assert.deepEqual(await r,{done:true,value:undefined})
  trace.push(['effects',...effects])
  return trace
}
export function closeOutcome(bodyThrow,cleanupThrow){
  return {effects:['value','cleanup-start','pulse-pending','cleanup-end'],
    outcome:bodyThrow?'original-body':cleanupThrow?'cleanup-error':'done'}
}
async function nativeClose(bodyThrow,cleanupThrow){
  const cleanup=gate(),started=gate(),effects=[]
  async function* gen(){
    try{yield 7}
    finally{effects.push('cleanup-start');started.resolve(); await cleanup.promise;effects.push('cleanup-end');if(cleanupThrow)throw 'cleanup-error'}
  }
  let outcome
  const run=(async()=>{
    for await(const v of gen()){
      assert.equal(v,7);effects.push('value')
      if(bodyThrow) throw 'original-body'
      break
    }
    return 'done'
  })().then(v=>{outcome=v},e=>{outcome=e})
  await started.promise
  await tick(()=>{
    assert.equal(outcome,undefined)
    effects.push('pulse-pending')
  })
  cleanup.resolve()
  await run
  return {effects,outcome}
}
export async function asyncGeneratorSourceControls(){
  assert.deepEqual(await nativeQueued(),queuedModel())
  for(const body of [false,true])for(const cleanup of [false,true])
    assert.deepEqual(await nativeClose(body,cleanup),closeOutcome(body,cleanup))
}
if(process.argv[1]?.endsWith('/check-async-generator-queue-source.mjs')){
  await asyncGeneratorSourceControls()
  console.log('5 authored native async-generator queue / cleanup controls')
}
