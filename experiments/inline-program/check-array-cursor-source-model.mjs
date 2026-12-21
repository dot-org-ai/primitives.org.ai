import assert from 'node:assert/strict'
import {sourceShrink} from './check-array-length-source-model.mjs'

export function cursorModel(input,ops) {
  let length=input.length,writable=input.writable
  const slots=new Map(input.indices.map(x=>[x.i,x]))
  let i=0,finished=false
  const trace=[]
  for(const [op,a,b] of ops){
    if(op==='shrink'){
      const reduced=sourceShrink({length,writable,requested:a,requestWritable:b,indices:[...slots.values()]})
      for(const [tag,index] of reduced.trace)if(tag==='deleted')slots.delete(index)
      ;({length,writable}=reduced)
      trace.push(['define',reduced.ok,length,writable])
    }else if(op==='grow'){
      if(writable)length=a
    }else {
      assert.equal(op,'next')
      if(finished||i>=length){finished=true;trace.push(['done']);continue}
      trace.push(['item',i,slots.has(i),slots.get(i)?.value]);i++
    }
  }
  return trace
}
function native(input,ops) {
  const a=new Array(input.length)
  for(const {i,value,configurable} of input.indices)Object.defineProperty(a,i,{value,configurable,writable:true,enumerable:true})
  if(!input.writable)Object.defineProperty(a,'length',{writable:false})
  const cursor=a.values(),trace=[]
  let i=0
  for(const [op,key,value] of ops){
    if(op==='shrink'){
      const ok=Reflect.defineProperty(a,'length',{value:key,...(value!==undefined?{writable:value}:{})})
      trace.push(['define',ok,a.length,Object.getOwnPropertyDescriptor(a,'length').writable])
    }else if(op==='grow'){
      const w=Object.getOwnPropertyDescriptor(a,'length').writable
      if(w)a.length=key
    }else {
      const item=cursor.next()
      if(item.done)trace.push(['done'])
      else{trace.push(['item',i,Object.hasOwn(a,i),item.value]);i++}
    }
  }
  return trace
}
export function spreadProjection(trace,arity) {
  const values=trace.filter(x=>x[0]==='item').map(x=>x[3])
  return {values,typedAdmitted:values.length===arity&&values.every(Number.isSafeInteger)}
}
export function cursorControls() {
  let cases=0
  for(const hole of [true,false])for(const block of [false,true])for(const lock of [undefined,false])for(const bound of [0,2,3,4]){
    const input={length:4,writable:true,indices:[{i:0,value:7,configurable:true},{i:2,value:9,configurable:!block},{i:3,value:11,configurable:true}]}
    if(!hole)input.indices.push({i:1,value:undefined,configurable:true})
    const ops=[['next'],['next'],['shrink',bound,lock],['next'],['next'],['next'],['grow',6],['next']]
    const expected=cursorModel(input,ops)
    assert.deepEqual(native(input,ops),expected)
    assert.equal(expected[1][2],!hole)
    assert.equal(expected[1][3],undefined)
    assert.deepEqual(expected.at(-1),['done'])
    const spread=spreadProjection(expected,3)
    assert.equal(spread.typedAdmitted,false)
    cases++
  }
  for(const slots of [[7,,9],[7,undefined,9],[7,8,9]]){
    const input={length:slots.length,writable:true,indices:Object.keys(slots).map(i=>({i:+i,value:slots[i],configurable:true}))}
    const expected=spreadProjection(cursorModel(input,[['next'],['next'],['next'],['next']]),3)
    assert.deepEqual(((...args)=>args)(...slots),expected.values)
    assert.equal(expected.typedAdmitted,Number.isSafeInteger(slots[1]))
    cases++
  }
  return cases
}
if(process.argv[1]?.endsWith('/check-array-cursor-source-model.mjs'))console.log(cursorControls()+' independent native cursor/spread cases')
