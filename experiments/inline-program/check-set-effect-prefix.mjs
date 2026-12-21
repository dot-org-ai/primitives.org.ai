import assert from 'node:assert/strict'

// Source-side bounded OrdinarySet relation. Descriptor search does not invoke getter.
// For this authored scope the objects are extensible and data descriptors writable.
export function setRelation({slot,prior,rhs,throws,returned=999}) {
  const trace=[['prior',prior]]
  const state={prefix:prior}
  const completion={}
  trace.push(['rhs',rhs])
  if(slot==='setter'){
    trace.push(['setter','base','child',rhs])
    state.stored=rhs
    trace.push(['stored','child',rhs])
    if(throws) completion.throw=throws
    else completion.value=rhs
    assert.notEqual(returned,undefined)
  } else if(slot==='getter-only') completion.throw='TypeError'
  else {state.x=rhs; completion.value=rhs; trace.push(['own','child',rhs])}
  return {trace,state,completion}
}
function nativeCase({slot,prior,rhs,throws,returned=999}){
  const trace=[['prior',prior]], base={}, child=Object.create(base)
  child.prefix=prior
  if(slot==='setter') Object.defineProperty(base,'x',{set(n){
    trace.push(['setter','base',this===child?'child':'base',n])
    this.stored=n
    trace.push(['stored',this===child?'child':'base',n])
    if(throws) throw throws
    return returned
  }})
  if(slot==='getter-only') Object.defineProperty(base,'x',{get(){assert.fail('setter resolution invoked getter')}})
  if(slot==='data') Object.defineProperty(base,'x',{value:5,writable:true})
  const rhsValue=()=>{trace.push(['rhs',rhs]);return rhs}
  let result
  try {result={value:child.x=rhsValue()}} catch(e) {result={throw:e instanceof TypeError?'TypeError':e}}
  if(Object.hasOwn(child,'x')) trace.push(['own','child',child.x])
  return {trace,state:{...child},completion:result}
}
export function setControls(){
  let checked=0
  for(const slot of ['setter','getter-only','data','absent']) for(const rhs of [0,7])
  for(const throws of slot==='setter'?[0,42]:[0]) for(const returned of [3,91]){
    const input={slot,prior:11,rhs,throws,returned}
    assert.deepEqual(setRelation(input),nativeCase(input))
    checked++
  }
  const abrupt=setRelation({slot:'setter',prior:11,rhs:7,throws:42})
  assert.throws(()=>assert.deepEqual({...abrupt,state:{prefix:11}},abrupt))
  assert.throws(()=>assert.deepEqual({...abrupt,trace:[...abrupt.trace,['publish',7]]},abrupt))
  return checked
}
if(process.argv[1]?.endsWith('/check-set-effect-prefix.mjs')) console.log(setControls()+' native source/set relation outcomes; rollback and postthrow publication mutants rejected')
