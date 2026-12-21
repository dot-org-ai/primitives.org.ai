import assert from 'node:assert/strict'

// Finite check of a resolution-selection model, not a proof of the linker.
// "unresolved" and "ambiguous" are distinct from absence of an explicit route.
const missing = Object.freeze({tag:'unresolved'})
const ambiguous = Object.freeze({tag:'ambiguous'})
const a = Object.freeze({tag:'cell', module:'a', export:'x'})
const b = Object.freeze({tag:'cell', module:'b', export:'x'})
const outcomes = [missing,ambiguous,a,b]

function reference(explicit, visitStar) {
  if(explicit.present) return explicit.outcome
  let candidate = missing
  for(const result of visitStar()) {
    if(result.tag==='ambiguous') return ambiguous
    if(result.tag==='unresolved') continue
    if(candidate!==missing && candidate!==result) return ambiguous
    candidate=result
  }
  return candidate
}

function check(candidate){
  let explicitChecks=0, starChecks=0
  const starLists=[[]]
  for (const x of outcomes) {
    starLists.push([x])
    for (const y of outcomes) starLists.push([x,y])
  }
  for(const outcome of outcomes) for(const alternatives of starLists){
    let visits=0
    assert.equal(candidate({present:true,outcome},()=>{visits++; return alternatives}),outcome)
    assert.equal(visits,0)
    explicitChecks++
  }
  for(const alternatives of starLists){
    const cells=new Set(alternatives.filter(x=>x.tag==='cell'))
    const expected=alternatives.includes(ambiguous)||cells.size>1?ambiguous:
      cells.size===1?[...cells][0]:missing
    assert.equal(candidate({present:false},()=>alternatives),expected)
    starChecks++
  }
  assert.equal(explicitChecks,84)
  assert.equal(starChecks,21)
}
check(reference)
assert.throws(()=>check((explicit,stars)=>reference(
  explicit.outcome===missing?{present:false}:explicit,stars)))
assert.throws(()=>check((explicit,stars)=>{
  if(explicit.present) stars()
  return reference(explicit,stars)
}))
console.log('84 explicit-route + 21 star-only finite checks; two mutants rejected')
