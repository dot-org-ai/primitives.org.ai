import assert from 'node:assert/strict'

// Finite source model. result records are {done,value}; explicit TypeError
// tags denote language outcomes, not admission failure or host errors.
export function closeModel({stop,returnMode}){
  const trace=[['next',0]]
  if(stop==='step')return {trace,error:'step'}
  trace.push(['body',7])
  if(stop==='normal'){trace.push(['next',1]);return {trace}}
  trace.push(['get-return'])
  const supplied=returnMode!=='missing'
  if(supplied&&returnMode!=='noncallable'&&returnMode!=='getter-throw')trace.push(['call-return'])
  if(stop==='body-throw')return {trace,error:'body'}
  const error=returnMode==='getter-throw'?'get-return':returnMode==='throw'?'return':
    returnMode==='noncallable'||returnMode==='primitive'?'TypeError':undefined
  return error?{trace,error}:{trace}
}

function native({stop,returnMode}){
  const trace=[]
  const iterable={
    [Symbol.iterator](){
      let i=0
      return {
        next(){
          const n=i++;trace.push(['next',n])
          if(stop==='step')throw 'step'
          return n===0?{done:false,value:7}:{done:true}
        },
        get return(){
          trace.push(['get-return'])
          if(returnMode==='missing')return undefined
          if(returnMode==='getter-throw')throw 'get-return'
          if(returnMode==='noncallable')return 7
          return ()=>{
            trace.push(['call-return'])
            if(returnMode==='throw')throw 'return'
            return returnMode==='primitive'?7:{done:true}
          }
        },
      }
    },
  }
  try{
    for(const v of iterable){
      trace.push(['body',v])
      if(stop==='break')break
      if(stop==='body-throw')throw 'body'
    }
    return {trace}
  }catch(e){return {trace,error:e instanceof TypeError?'TypeError':e}}
}
export function closeControls(){
  let cases=0
  for(const stop of ['normal','step','break','body-throw'])
  for(const returnMode of ['missing','noncallable','getter-throw','throw','primitive','object']){
    const source={stop,returnMode}
    assert.deepEqual(native(source),closeModel(source))
    cases++
  }
  return cases
}
if(process.argv[1]?.endsWith('/check-iterator-close-source-model.mjs')) console.log(closeControls()+' finite authored IteratorClose controls')
