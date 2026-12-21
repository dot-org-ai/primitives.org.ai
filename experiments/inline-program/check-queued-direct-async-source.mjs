import assert from 'node:assert/strict'

const latch=()=>{
  let resolve
  const promise=new Promise(r=>{resolve=r})
  return {promise,resolve}
}
const pulse=()=>new Promise(r=>queueMicrotask(r))

// Finite projected source relation, no target job IDs or kernel helpers.
// Two source yields are available. Once queued return is chosen, subsequent
// requests are held until cleanup and never enter the second source yield.
export function queueOutcomes(methods, terminalValue=9) {
  const effects=['enter']
  let nextValue=4,closed=false
  const settlements=[]
  for(const method of methods) {
    if(method==='return'){
      if(!closed){effects.push('finally-enter','finally-exit');closed=true}
      settlements.push({method,done:true,value:terminalValue})
    }else if(closed)settlements.push({method,done:true,value:undefined})
    else{
      effects.push('yield-'+nextValue)
      settlements.push({method,done:false,value:nextValue++})
    }
  }
  return {effects,settlements}
}
async function native(methods, terminalValue){
  const effects=[],settlements=[]
  const before=latch(), cleanup=latch(), closing=latch()
  async function* authored(){
    effects.push('enter')
    try{
      await before.promise
      effects.push('yield-4');yield 4
      effects.push('yield-5');yield 5
    }finally{effects.push('finally-enter');closing.resolve();await cleanup.promise;effects.push('finally-exit')}
  }
  const it=authored()
  const pending=methods.map(method=>it[method](method==='return'?terminalValue:undefined)
    .then(r=>{settlements.push({method,...r});return r}))
  await pulse()
  assert.deepEqual(effects,['enter'])
  assert.deepEqual(settlements,[])
  before.resolve()
  await closing.promise
  await pulse()
  assert.deepEqual(settlements.map(x=>x.method),methods.slice(0,methods.indexOf('return')))
  assert(!effects.includes('finally-exit'))
  cleanup.resolve()
  await Promise.all(pending)
  return {effects,settlements}
}
export async function directQueueControls(){
  let n=0
  for(const methods of [['next','return','next'],['next','next','return']])for(const value of [9,0,null]){
    assert.deepEqual(await native(methods,value),queueOutcomes(methods,value))
    n++
  }
  return n
}
if(process.argv[1]?.endsWith('/check-queued-direct-async-source.mjs')) console.log(await directQueueControls()+' authored direct async-generator queue controls')
