import assert from 'node:assert/strict'

// Model vector inputs separately from cursor state. The optional custom
// protocol here is used only to expose order in authored native controls.
export function iteratorBindingModel(vector,{rest,abrupt,instrumentElisionValue=false}) {
  const trace=[]
  let cursor=0,done=false
  function step(readValue){
    if(done)return undefined
    const i=cursor++
    trace.push(['step',i])
    if(i>=vector.length){done=true;return undefined}
    if(!readValue)return undefined
    trace.push(['read',i])
    return vector[i]
  }
  const close=()=>{if(!done){done=true;trace.push(['close'])}}
  const out={}
  try {
    out.a=step(true)
    if(out.a===undefined){trace.push(['default','a']);out.a=4}
    step(instrumentElisionValue)
    out.b=step(true)
    if(out.b===undefined){
      trace.push(['default','b'])
      if(abrupt)throw 'fail'
      out.b=out.a+3
    }
    if(rest){
      out.tail=[]
      while(!done){const next=step(true);if(!done)out.tail.push(next)}
    }
    close()
    return {trace,out}
  }catch(e){close();return {trace,error:e}}
}
function native(vector,{rest,abrupt}){
  const trace=[]
  const iterable={
    [Symbol.iterator](){
      let next=0
      return {
        next(){
          const i=next++
          trace.push(['step',i])
          return i>=vector.length?{done:true}:{done:false,get value(){trace.push(['read',i]);return vector[i]}}
        },
        return(){trace.push(['close']);return {done:true}},
      }
    },
  }
  const aDefault=()=>{trace.push(['default','a']);return 4}
  const bDefault=a=>{trace.push(['default','b']);if(abrupt)throw 'fail';return a+3}
  try{
    if(rest){const[a=aDefault(),,b=bDefault(a),...tail]=iterable;return {trace,out:{a,b,tail}}}
    const[a=aDefault(),,b=bDefault(a)]=iterable
    return {trace,out:{a,b}}
  }catch(e){return {trace,error:e}}
}
export function bindingControls(){
  let n=0
  for(const input of [[],[undefined],[0,8],[undefined,2,undefined,7,undefined],[7,2,0,11],[,5,,12]])
  for(const rest of [false,true])for(const abrupt of [false,true]){
    const pattern={rest,abrupt}
    const observed=native(input,pattern)
    const baseline=iteratorBindingModel(input,pattern)
    if(process.versions.bun) {
      const bunObserved=iteratorBindingModel(input,{...pattern,instrumentElisionValue:true})
      assert.deepEqual(observed,bunObserved)
      const stripElisionRead=rows=>rows.filter(x=>!(x[0]==='read'&&x[1]===1))
      assert.deepEqual({...observed,trace:stripElisionRead(observed.trace)},
        {...baseline,trace:stripElisionRead(baseline.trace)})
    }else assert.deepEqual(baseline,observed)
    n++
  }
  const held=iteratorBindingModel([undefined,7,undefined,8],{rest:true,abrupt:true})
  assert.deepEqual(held.trace,[['step',0],['read',0],['default','a'],['step',1],['step',2],['read',2],['default','b'],['close']])
  return n
}
if(process.argv[1]?.endsWith('/check-iterator-binding-source-model.mjs')) console.log(bindingControls()+ ' finite native iterator-binding controls ('+(process.versions.bun?'Bun elision-value read':'Node no elision-value read')+')')
