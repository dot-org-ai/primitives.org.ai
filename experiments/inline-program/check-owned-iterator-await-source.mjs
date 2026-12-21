import assert from 'node:assert/strict'

const modes = ['exhaust','break','continue','body-throw','await-reject','next-throw']
const closeModes = ['normal','throw']
const label = (name,i) => name+':'+i

// A finite source relation for ordinary for-of around one genuine body gate per
// entered iteration. The close method remains synchronous, not AsyncIteratorClose.
export function ownedIteratorAwaitRelation({mode,close,first=0}){
  if(!modes.includes(mode)||!closeModes.includes(close)||![0,1].includes(first))throw new TypeError('fixture inputs')
  const trace=[], checkpoints=[]
  let outcome={kind:'normal',value:17}, origin='loop'
  for(let i=0;i!==3;i++){
    trace.push(label('next',i))
    if(i===2)break
    if(mode==='next-throw'&&i===first){outcome={kind:'throw',value:53};origin='next';break}
    trace.push(label('body',i))
    checkpoints.push(trace.slice())
    const chosen=i===first?mode:'exhaust'
    if(chosen!=='await-reject')trace.push(label('resume',i))
    if(chosen==='continue')continue
    if(!['break','body-throw','await-reject'].includes(chosen)){
      trace.push(label('suffix',i))
      continue
    }
    trace.push('close')
    if(chosen!=='break'){outcome={kind:'throw',value:42};origin=chosen}
    else if(close==='throw'){outcome={kind:'throw',value:42};origin='close'}
    break
  }
  if(outcome.kind==='normal')trace.push('publication')
  return {trace,checkpoints,outcome,origin}
}

function latch(){
  let resolve,reject
  const promise=new Promise((a,b)=>{resolve=a;reject=b})
  return {promise,resolve,reject}
}

async function native({mode,close,first=0},expected){
  const trace=[], open=[latch(),latch()], parked=[latch(),latch()]
  let pulls=0, settled=false
  const iterable={[Symbol.iterator](){return {
    next(){
      const i=pulls++
      trace.push(label('next',i))
      if(mode==='next-throw'&&i===first)throw 53
      return i===2?{done:true}:{done:false,value:i}
    },
    return(){
      trace.push('close')
      if(close==='throw')throw 42
      return {done:true}
    },
  }}}
  async function authored(){
    for(const i of iterable){
      trace.push(label('body',i));parked[i].resolve()
      await open[i].promise
      trace.push(label('resume',i))
      if(i===first){
        if(mode==='break')break
        if(mode==='continue')continue
        if(mode==='body-throw')throw 42
      }
      trace.push(label('suffix',i))
    }
    trace.push('publication')
    return 17
  }
  const result=authored().then(
    value=>{settled=true;return {kind:'normal',value}},
    value=>{settled=true;return {kind:'throw',value}},
  )
  for(const [i,expectedPrefix] of expected.checkpoints.entries()){
    await Promise.race([parked[i].promise,result])
    // No extra next() or close(), even after an intervening native microtask.
    await Promise.resolve()
    assert.equal(settled,false)
    assert.deepEqual(trace,expectedPrefix)
    if(mode==='await-reject'&&i===first)open[i].reject(42)
    else open[i].resolve()
  }
  return {trace,outcome:await result}
}

if(process.argv[1]?.endsWith('/check-owned-iterator-await-source.mjs')){
  let n=0
  for(const mode of modes)for(const close of closeModes)for(const first of [0,1]){
    const plan={mode,close,first}, {trace,outcome,...rest}=ownedIteratorAwaitRelation(plan)
    assert.deepEqual(await native(plan,{trace,outcome,...rest}),{trace,outcome})
    n++
  }
  const a=ownedIteratorAwaitRelation({mode:'body-throw',close:'throw'})
  const b=ownedIteratorAwaitRelation({mode:'break',close:'throw'})
  // Same scalar and visible trace on purpose; the source completion entering
  // close differs, so these observations alone do not witness which won.
  assert.deepEqual([a.trace,a.outcome],[b.trace,b.outcome])
  assert.notEqual(a.origin,b.origin)
  console.log(n+' native custom-iterator awaited-body cases; equal final scalar/trace does not identify close precedence')
}
