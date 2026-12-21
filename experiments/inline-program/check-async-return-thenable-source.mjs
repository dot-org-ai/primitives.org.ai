import assert from 'node:assert/strict'
const gate=()=>{
  let open
  const promise=new Promise(r=>{open=r})
  return {open,promise}
}
export function asyncReturnProjection(mode,kind,value) {
  return {outcome:{kind:kind==='fulfill'?'fulfill':'reject',value},
    internal:mode==='await'?[kind==='fulfill'?'body:resumed':'body:caught']:[]}
}
async function authored(mode,kind,value){
  const trace=[], drain=gate(), entered=gate()
  let reads=0,calls=0
  const owned={get then(){
    reads++
    trace.push('Get')
    if(kind==='get-throw')throw value
    return function(resolve,reject){
      assert.equal(this,owned)
      calls++;trace.push('then:call');entered.open()
      drain.promise.then(()=>{
        trace.push('then:settle')
        if(kind==='fulfill'){resolve(value);reject(99)}
        else{reject(value);resolve(99)}
      })
    }
  }}
  async function direct(){trace.push('body:start');return owned}
  async function awaited(){
    trace.push('body:start')
    try{
      const result=await owned
      trace.push('body:resumed')
      return result
    }catch(error){trace.push('body:caught');throw error}
  }
  const p=(mode==='return'?direct:awaited)()
  assert.deepEqual(trace,['body:start','Get'])
  assert.deepEqual([reads,calls],[1,0])
  trace.push('caller:after-call')
  const outcome=p.then(value=>{trace.push('caller:fulfilled');return {kind:'fulfill',value}},
    value=>{trace.push('caller:rejected');return {kind:'reject',value}})
  if(kind!=='get-throw'){
    await entered.promise
    await Promise.resolve()
    trace.push('caller:pulse-held')
    assert(!trace.includes('caller:fulfilled')&&!trace.includes('caller:rejected'))
    drain.open()
  }else await Promise.resolve()
  const answer=await outcome
  assert.deepEqual([reads,calls],[1,Number(kind!=='get-throw')])
  const projected=asyncReturnProjection(mode,kind,value)
  assert.deepEqual(answer,projected.outcome)
  const expected=['body:start','Get','caller:after-call',...(kind==='get-throw'?[]:['then:call','caller:pulse-held','then:settle']),
    ...projected.internal,kind==='fulfill'?'caller:fulfilled':'caller:rejected']
  assert.deepEqual(trace,expected)
}
async function settledPromise(mode,kind){
  const trace=[]
  const input=kind==='fulfill'?Promise.resolve(7):Promise.reject(7)
  async function direct(){return input}
  async function awaited(){return await input}
  const result=(mode==='return'?direct:awaited)().then(v=>{trace.push('fulfilled');return v},
    e=>{trace.push('rejected');return e})
  let tick=0
  const pulse=()=>{trace.push('pulse'+ ++tick);if(tick<4)queueMicrotask(pulse)}
  queueMicrotask(pulse)
  assert.equal(await result,7)
  await new Promise(r=>setImmediate(r))
  return trace
}

if(process.argv[1]?.endsWith('/check-async-return-thenable-source.mjs')){
  for(const mode of ['return','await'])for(const kind of ['fulfill','reject','get-throw'])for(const value of [0,42])await authored(mode,kind,value)
  for(const kind of ['fulfill','reject']){
    const [direct,awaited]=await Promise.all([settledPromise('return',kind),settledPromise('await',kind)])
    const terminal=kind==='fulfill'?'fulfilled':'rejected'
    assert.deepEqual(direct,['pulse1','pulse2',terminal,'pulse3','pulse4'])
    assert.deepEqual(awaited,['pulse1',terminal,'pulse2','pulse3','pulse4'])
  }
  console.log('12 owned async return/await thenable cases and 4 settled-Promise adoption timing controls')
}
