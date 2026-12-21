import assert from 'node:assert/strict'

// Independent bounded ArraySetLength source judgment, concrete array length attributes
// configurability/enumerability fixed false. Indexed shape only, no coercion or Proxy.
// Ordered internal effects are model output, not claimed native audit events.
export function sourceShrink({length,writable,requested,requestWritable,indices}){
  const live=new Map(indices.map(x=>[x.i,x]))
  const trace=[]
  if(!writable&&(requested!==length||requestWritable===true))
    return {ok:false,length,writable,live:[...live.keys()],trace}
  const finalWritable=requestWritable??writable
  if(requested>=length) return {ok:true,length:requested,writable:finalWritable,live:[...live.keys()],trace}
  // In this finite source model, scan every numeric candidate downward and ignore holes.
  for(let i=length-1;i>=requested;i--){
    const descriptor=live.get(i)
    if(!descriptor)continue
    if(!descriptor.configurable){
      trace.push(['blocked',i])
      return {ok:false,length:i+1,writable:finalWritable,live:[...live.keys()],trace}
    }
    live.delete(i)
    trace.push(['deleted',i])
  }
  return {ok:true,length:requested,writable:finalWritable,live:[...live.keys()],trace}
}
export function compareNative(input){
  const a=new Array(input.length)
  for(const x of input.indices)Object.defineProperty(a,x.i,{value:x.i+1,configurable:x.configurable,enumerable:true,writable:true})
  if(!input.writable)Object.defineProperty(a,'length',{writable:false})
  const d={value:input.requested}
  if(input.requestWritable!==undefined)d.writable=input.requestWritable
  const ok=Reflect.defineProperty(a,'length',d)
  const expected=sourceShrink(input)
  assert.deepEqual({ok,length:a.length,writable:Object.getOwnPropertyDescriptor(a,'length').writable,
    live:Object.keys(a).map(Number)}, {ok:expected.ok,length:expected.length,writable:expected.writable,live:expected.live})
  if(!ok){
    const b=new Array(input.length)
    for(const x of input.indices)Object.defineProperty(b,x.i,{value:x.i+1,configurable:x.configurable,enumerable:true,writable:true})
    if(!input.writable)Object.defineProperty(b,'length',{writable:false})
    assert.throws(()=>Object.defineProperty(b,'length',d),TypeError)
    assert.equal(b.length,expected.length)
    assert.equal(Object.getOwnPropertyDescriptor(b,'length').writable,expected.writable)
    assert.deepEqual(Object.keys(b).map(Number),expected.live)
  }
}
export function arrayControls(){
  const length=4
  let count=0
  for(let code=0;code<3**length;code++){
    const indices=[]
    let c=code
    for(let i=0;i<length;i++){const k=c%3;c=Math.floor(c/3);if(k>0)indices.push({i,configurable:k===1})}
    for(let requested=0;requested<=length+1;requested++)for(const requestWritable of [undefined,false,true])
    for(const writable of [false,true]){
      compareNative({length,writable,requested,requestWritable,indices})
      count++
    }
  }
  const specific={length:7,writable:true,requested:1,requestWritable:false,
    indices:[{i:1,configurable:true},{i:2,configurable:false},{i:4,configurable:false},{i:5,configurable:true},{i:6,configurable:true}]}
  compareNative(specific)
  const model=sourceShrink(specific)
  assert.deepEqual(model,{ok:false,length:5,writable:false,live:[1,2,4],trace:[['deleted',6],['deleted',5],['blocked',4]]})
  for(const mutation of [
    {...model,length:1}, {...model,writable:true}, {...model,live:[1,2,4,5,6]},
    {...model,trace:[['deleted',5],['deleted',6],['blocked',4]]},
  ]) assert.throws(()=>assert.deepEqual(mutation,model))
  return count+1
}
if(process.argv[1]?.endsWith('/check-array-length-source-model.mjs')){
  console.log(arrayControls()+' native bounded ArraySetLength cases including blocked shrink, final writability and strict surface')
}
