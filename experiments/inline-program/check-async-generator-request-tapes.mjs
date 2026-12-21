import assert from 'node:assert/strict'

const latch=()=>{
  let resolve
  const promise=new Promise(r=>{resolve=r})
  return {promise,resolve}
}

// Independent source-level projection of the controlled two-yield fixture.
// No implementation helpers, internal job IDs, or engine scheduling assumptions.
export function sourceTape(tape) {
  let open=true, next=4
  const effects=['start'], results=[]
  for(const [kind,...args] of tape){
    if(kind==='return'){
      if(open){effects.push('close-enter','close-exit');open=false}
      results.push({done:true,value:args[0]})
    }else if(open){
      if(next>5)throw new Error('fixture excludes natural completion')
      effects.push('yield:'+next)
      results.push({done:false,value:next++})
    }else results.push({done:true,value:undefined})
  }
  return {effects,results}
}

async function nativeTape(tape) {
  const before=latch(), close=latch(), closing=latch()
  const effects=[], settled=[]
  async function* authored(){
    effects.push('start')
    try {
      await before.promise
      effects.push('yield:4');yield 4
      effects.push('yield:5');yield 5
    } finally {
      effects.push('close-enter');closing.resolve()
      await close.promise
      effects.push('close-exit')
    }
  }
  const iterator=authored()
  const pending=tape.map(([method,...args],i)=>iterator[method](...args).then(result=>{
    settled.push(i)
    return result
  }))
  await Promise.resolve()
  assert.deepEqual(effects,['start'])
  assert.deepEqual(settled,[])
  before.resolve()
  await closing.promise
  await Promise.resolve()
  assert.deepEqual(settled,Array.from({length:tape.findIndex(([kind])=>kind==='return')},(_,i)=>i))
  assert(!effects.includes('close-exit'))
  close.resolve()
  const results=await Promise.all(pending)
  assert.deepEqual(settled,tape.map((_,i)=>i))
  return {effects,results}
}

if(process.argv[1]?.endsWith('/check-async-generator-request-tapes.mjs')){
  for(const tape of [
    [['next',90],['return',0],['next',88],['return',null]],
    [['next',90],['next',88],['return',null],['return',0]]
  ]){
    assert.deepEqual(await nativeTape(tape),sourceTape(tape))
  }
  console.log('2 authored 4-request tapes: FIFO settlement, cleanup held, 0/null remain distinct')
}
