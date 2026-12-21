import assert from 'node:assert/strict'
const latch=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}}
const within=n=>Number.isInteger(n)&&n>=0&&n<=20
export function statefulSourceRelation({seed,value,fulfilled}){
  if(!within(seed)||!within(value)||typeof fulfilled!=='boolean')throw new TypeError('closed scalar fixture')
  const id='one-owned-allocation', key={owner:'one-module',site:'intrinsic',occurrence:1}
  const before={pc:'body-entry',scope:{point:'absent'},heap:[],observations:[],ports:'absent'}
  const parked={pc:'pending-await',scope:{point:id},heap:[[id,seed]],observations:[seed+3],ports:'absent',key}
  const chosen=fulfilled?{pc:'resumed-body',scope:{point:id},heap:[[id,value]],observations:[seed+3,value+4,3*value+5],
    ports:{omitted:3*value+4,withHole:3*value+5}}:
    {pc:'rejected',scope:{point:id},heap:[[id,seed]],observations:[seed+3],ports:'absent',reason:42}
  return {before,parked,chosen}
}
export function verifyStatefulSourceRelation(input,proposed){assert.deepStrictEqual(proposed,statefulSourceRelation(input))}

async function native(input){
  class Point {
    constructor(raw){this.raw=raw}
    size(x,y){return this.raw+x+y}
  }
  function pair(a=4,b=a+3){return a+a+b+arguments.length}
  let prior, after, allocated=0, settled=false
  const obs=[], hold=latch()
  async function authored(){
    const point=new Point(input.seed);allocated++;prior=point
    obs.push(point.size(2,1))
    await hold.promise
    after=point
    point.raw=input.value
    const omitted=pair(point.raw,...[]), withHole=pair(point.raw,...[,])
    obs.push(point.size(3,1),withHole)
    return {omitted,withHole}
  }
  const result=authored().then(ports=>{settled=true;return {ports}},reason=>{settled=true;return {ports:'absent',reason}})
  await Promise.resolve()
  assert.equal(settled,false);assert.equal(allocated,1);assert.equal(after,undefined)
  const parked={raw:prior.raw,obs:[...obs]}
  if(input.fulfilled)hold.resolve(1)
  else hold.reject(42)
  const terminal=await result
  assert.equal(allocated,1)
  assert.equal(after,input.fulfilled?prior:undefined)
  return {parked,raw:prior.raw,obs,...terminal}
}
if(process.argv[1]?.endsWith('/check-stateful-program-refinement-source.mjs')){
  let cases=0,mutants=0
  for(const seed of [0,3,7])for(const value of [0,3,7])for(const fulfilled of [true,false]){
    const input={seed,value,fulfilled}, relation=statefulSourceRelation(input), got=await native(input)
    assert.deepEqual(got,{parked:{raw:relation.parked.heap[0][1],obs:relation.parked.observations},
      raw:relation.chosen.heap[0][1],obs:relation.chosen.observations,ports:relation.chosen.ports,
      ...(fulfilled?{}:{reason:42})})
    verifyStatefulSourceRelation(input,relation)
    for(const alternate of [
      r=>{r.parked.pc='body-entry'},
      r=>{r.chosen.heap[0][0]='second-allocation'},
      r=>{r.parked.key.occurrence=2},
      r=>{r.parked.ports={omitted:3*value+4,withHole:3*value+5}},
    ]){
      const mutant=structuredClone(relation);alternate(mutant)
      assert.throws(()=>verifyStatefulSourceRelation(input,mutant));mutants++
    }
    cases++
  }
  console.log(cases+' native held body/heap cases, '+mutants+' source model PC/identity/readiness negatives')
}
