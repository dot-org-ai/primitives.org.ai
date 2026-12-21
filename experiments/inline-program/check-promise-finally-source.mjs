import assert from 'node:assert/strict'
const gate=()=>{
  let open
  const promise=new Promise(r=>{open=r})
  return {open,promise}
}
// Independent projection of normal cleanup versus abrupt cleanup. The
// cleanup scalar is not consulted on a normal completion.
export function finallyProjection(original,cleanup,cleanupValue) {
  return ['throw','promise-reject','thenable-reject','thenable-get-throw'].includes(cleanup)
    ? {kind:'reject',value:cleanupValue}:original
}
async function run(original,cleanup,cleanupValue) {
  const started=gate(), pause=gate(), subscribed=gate()
  const trace=[], settlements=[]
  const base=original.kind==='fulfill'?Promise.resolve(original.value):Promise.reject(original.value)
  const wrapped=base.finally(function(){
    assert.equal(arguments.length,0)
    trace.push('cleanup')
    started.open()
    if(cleanup==='throw')throw cleanupValue
    if(cleanup==='normal')return cleanupValue
    if(cleanup.startsWith('thenable'))return {get then(){
      trace.push('then:Get')
      if(cleanup==='thenable-get-throw')throw cleanupValue
      return function(resolve,reject){
        trace.push('then:call')
        subscribed.open()
        pause.promise.then(()=>{
          trace.push('cleanup:complete')
          ;(cleanup==='thenable-reject'?reject:resolve)(cleanupValue)
        })
      }
    }}
    return pause.promise.then(()=>{
      trace.push('cleanup:complete')
      if(cleanup==='promise-reject')throw cleanupValue
      return cleanupValue
    })
  })
  const observed=wrapped.then(value=>settlements.push({kind:'fulfill',value}),value=>settlements.push({kind:'reject',value}))
  assert.deepEqual(trace,[])
  trace.push('after-register')
  await started.promise
  const suspended=cleanup.startsWith('promise-')||['thenable-resolve','thenable-reject'].includes(cleanup)
  if(suspended){
    if(cleanup.startsWith('thenable'))await subscribed.promise
    await Promise.resolve()
    trace.push('pulse-held')
    assert.deepEqual(settlements,[])
    assert(!trace.includes('cleanup:complete'))
    pause.open()
  }
  await observed
  trace.push('outer:observed')
  assert.equal(settlements.length,1)
  assert.deepEqual(settlements[0],finallyProjection(original,cleanup,cleanupValue))
  const expected=['after-register','cleanup']
  if(cleanup.startsWith('thenable'))expected.push('then:Get')
  if(suspended){
    if(cleanup.startsWith('thenable'))expected.push('then:call')
    expected.push('pulse-held','cleanup:complete')
  }
  expected.push('outer:observed')
  assert.deepEqual(trace,expected)
  return {trace,outcome:settlements[0]}
}
if(process.argv[1]?.endsWith('/check-promise-finally-source.mjs')){
  let n=0
  for(const kind of ['fulfill','reject'])for(const cleanup of ['normal','throw','promise-resolve','promise-reject','thenable-resolve','thenable-reject','thenable-get-throw']){
    for(const value of [0,42]){
      await run({kind,value:7},cleanup,value)
      n++
    }
  }
  assert.deepEqual(await run({kind:'reject',value:7},'thenable-resolve',0),
    await run({kind:'reject',value:7},'thenable-resolve',42))
  console.log(n+' authored native finally tapes: original completion, zero args, held await, abrupt override')
}
