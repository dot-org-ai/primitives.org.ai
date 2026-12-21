import assert from 'node:assert/strict'

const own=(o,k)=>Object.hasOwn(o,k)
const primitives=new Map([['undefined',undefined],['null',null],['false',false],['zero',0]])
const tags=[...primitives.keys(),'first','second']
const opaque=id=>({kind:'opaque-error',id})
const atom=tag=>primitives.has(tag)?{kind:tag}:opaque(tag)
const present=tag=>({present:true,payload:atom(tag)})
const lawful=tag=>tags.includes(tag)
const abrupt=tag=>({kind:'throw',...present(tag)})
const publish=tag=>primitives.has(tag)?{kind:tag}:{kind:'owned-error',name:'TypeError',cause:7}

export function catchPayloadRelation({input,cleanup=null}){
  // Input null in this declarative plan means no protected throw, not thrown null.
  if((input!==null&&!lawful(input))||(cleanup!==null&&!lawful(cleanup)))
    throw new TypeError('unsupported finite payload')
  const outcome=input===null?{kind:'normal'}:abrupt(input)
  const trace=input===null?[]:[['caught',atom(input)],['resumed',atom(input)]]
  const selected=cleanup!==null?abrupt(cleanup):outcome
  return {
    caught:input===null?{present:false}:present(input),
    selected,
    observed:{trace,result:selected.kind==='normal'?{kind:'normal'}:{kind:'throw',payload:publish(cleanup??input)}},
  }
}
export function checkCatchPayloadRelation(plan,witness){
  assert.deepEqual(witness,catchPayloadRelation(plan))
}

const latch=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}}
async function native({input,cleanup}){
  const first=new TypeError('fixed',{cause:7}),second=new TypeError('fixed',{cause:7})
  const values=new Map([...primitives,['first',first],['second',second]])
  const rev=new Map([...values].map(([tag,v])=>[v,tag]))
  const repr=v=>{assert(rev.has(v));return atom(rev.get(v))}
  const project=v=>{assert(rev.has(v));return publish(rev.get(v))}
  const bodyReady=latch(),catchGate=latch(),cleanupReady=latch(),cleanupGate=latch(),trace=[]
  let settled=false
  async function authored(){
    try{
      if(input!==null)throw values.get(input)
    }catch(reason){
      trace.push(['caught',repr(reason)])
      bodyReady.resolve()
      await catchGate.promise
      trace.push(['resumed',repr(reason)])
      throw reason
    }finally{
      cleanupReady.resolve()
      await cleanupGate.promise
    }
    return 17
  }
  const result=authored().then(
    ()=>{settled=true;return {kind:'normal'}},
    payload=>{settled=true;return {kind:'throw',payload:project(payload)}},
  )
  if(input!==null){
    await bodyReady.promise;await Promise.resolve()
    assert.equal(settled,false)
    assert.deepEqual(trace,[['caught',atom(input)]])
    catchGate.resolve()
  }
  await cleanupReady.promise;await Promise.resolve()
  assert.equal(settled,false)
  if(cleanup===null)cleanupGate.resolve()
  else cleanupGate.reject(values.get(cleanup))
  return {trace,result:await result}
}

if(process.argv[1]?.endsWith('/check-typed-catch-payload-source.mjs')){
  let tapes=0, rejected=0
  for(const input of [null,...tags])for(const cleanup of [null,...tags]){
    const plan={input,cleanup}, witness=catchPayloadRelation(plan)
    assert.deepEqual(await native(plan),witness.observed)
    for(const replacement of [{present:false},present('undefined'),present('null'),present('false'),present('zero'),present('first'),present('second')]){
      const mutant={...witness,caught:replacement}
      try{assert.deepEqual(replacement,witness.caught)}catch{
        assert.throws(()=>checkCatchPayloadRelation(plan,mutant));rejected++
      }
    }
    if(witness.selected.kind==='throw'){
      const noValue=structuredClone(witness);delete noValue.selected.payload
      assert.throws(()=>checkCatchPayloadRelation(plan,noValue));rejected++
    }
    tapes++
  }
  const a=catchPayloadRelation({input:'first'}), b=catchPayloadRelation({input:'second'})
  assert.deepEqual(a.observed.result,b.observed.result)
  assert.notDeepEqual(a.selected,b.selected)
  assert(own(catchPayloadRelation({input:'undefined'}).caught,'payload'))
  assert(!own(catchPayloadRelation({input:null}).caught,'payload'))
  console.log(tapes+' native catch/cleanup tapes; '+rejected+' present/tag/identity mutants refused by finite source relation')
}
