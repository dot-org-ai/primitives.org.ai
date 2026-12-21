import assert from 'node:assert/strict'

// Independent finite language judgment. Effects and binding publication are
// different components; private internal allocation is not a returned capability.
export function finiteConstruction({ready, initializerThrow, bodyThrow, arg, inheritedValue}){
  const observations=[90], internal=[], bindings=new Map(), identity='instance:0', holder='class:prototype'
  if(!ready) return {observations,internal,bindings,completion:{throw:'ReferenceError'}}
  internal.push(['allocate',identity],['initializer',identity])
  observations.push(1)
  if(initializerThrow) return {observations,internal,bindings,completion:{throw:initializerThrow}}
  const fields=new Map();fields.set('seed',5)
  observations.push(2,arg)
  internal.push(['initialize',identity,'raw',arg])
  fields.set('raw',arg)
  if(bodyThrow) return {observations,internal,bindings,completion:{throw:bodyThrow}}
  bindings.set('instance',identity)
  internal.push(['publish','instance',identity],['method',identity,holder])
  observations.push(fields.get('raw')+fields.get('seed')+inheritedValue)
  return {observations,internal,bindings,completion:{value:observations.at(-1)}}
}
function native(spec){
  const observations=[90]
  let published=false
  function run(C){const x=new C(spec.arg);published=true;observations.push(x.total())}
  function noClass(){run(C);class C {}}
  class C {
    seed=(()=>{observations.push(1);if(spec.initializerThrow)throw spec.initializerThrow;return 5})()
    constructor(arg){observations.push(2,arg);this.raw=arg;if(spec.bodyThrow)throw spec.bodyThrow}
    total(){return this.raw+this.seed+spec.inheritedValue}
  }
  try {
    if(!spec.ready)noClass();else run(C)
    return {observations,published,completion:{value:observations.at(-1)}}
  }catch(e){return {observations,published,completion:{throw:e instanceof ReferenceError?'ReferenceError':e}}}
}
export function classControls(){
  let cases=0
  for(const ready of [false,true]) for(const initializerThrow of [0,37]) for(const bodyThrow of [0,42])
  for(const arg of [2,9])for(const inheritedValue of [0,5]){
    const input={ready,initializerThrow,bodyThrow,arg,inheritedValue}
    const expected=finiteConstruction(input), actual=native(input)
    assert.deepEqual(actual,{observations:expected.observations,published:expected.bindings.has('instance'),completion:expected.completion})
    cases++
  }
  const abrupt=finiteConstruction({ready:true,initializerThrow:0,bodyThrow:42,arg:9,inheritedValue:0})
  assert(abrupt.internal.some(x=>x[0]==='initialize'))
  assert.equal(abrupt.bindings.size,0)
  assert(!abrupt.internal.some(x=>x[0]==='method'))
  return cases
}
if(process.argv[1]?.endsWith('/check-class-construction-model.mjs')) console.log(classControls()+' independently modeled/native construction cases')
