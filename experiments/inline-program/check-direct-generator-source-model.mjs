import assert from 'node:assert/strict'

export function modelControls(seed,commands){
  let phase='start',assigned,cleaned=false
  const effects=[], results=[]
  const cleanup=()=>{assert(!cleaned);cleaned=true;effects.push(seed)}
  for(const [method,...args] of commands){
    const value=args[0]
    const before=phase
    let out
    if(phase==='done'){
      out=method==='throw'?{throw:value}:{done:true,value:method==='return'?value:undefined}
    }else if(method==='throw'){
      if(phase!=='start')cleanup()
      phase='done';out={throw:value}
    }else if(method==='return'){
      if(phase!=='start')cleanup()
      phase='done';out={done:true,value}
    }else if(phase==='start'){
      phase='first';out={done:false,value:seed}
    }else if(phase==='first'){
      assigned=value;phase='second';out={done:false,value:assigned}
    }else{
      cleanup();phase='done';out={done:true,value:assigned}
    }
    results.push({method,argc:args.length,before,phase,out,effects:[...effects]})
  }
  return results
}
function native(seed,commands){
  const effects=[]
  function* authored(n){try{let received=yield n;yield received;return received}finally{effects.push(n)}}
  const gen=authored(seed)
  return commands.map(([method,...args])=>{
    let out
    try{out=gen[method](...args)}catch(e){out={throw:e}}
    return {out,effects:[...effects]}
  })
}
export function generatorControls(){
  let cases=0
  for(const seed of [0,7])for(const first of [[],[undefined],[null],[9]])
  for(const second of [[],[undefined],[null],[3]])for(const end of [['next'],['return',null],['throw',42]]){
    const tape=[['next',...first],['next',...second],end,['next',5],['return',7],['throw',8]]
    const actual=native(seed,tape)
    assert.deepEqual(modelControls(seed,tape).map(({out,effects})=>({out,effects})),actual)
    cases++
  }
  for(const cmd of [['return'],['return',null],['throw',42]]){
    const tape=[cmd,['next'],['return',null]]
    assert.deepEqual(modelControls(7,tape).map(({out,effects})=>({out,effects})),native(7,tape))
    cases++
  }
  const omitted=modelControls(7,[['next'],['next']])
  const explicit=modelControls(7,[['next',undefined],['next',undefined]])
  assert.deepEqual(omitted.map(x=>x.out),explicit.map(x=>x.out))
  assert.notDeepEqual(omitted.map(x=>x.argc),explicit.map(x=>x.argc))
  return cases
}
if(process.argv[1]?.endsWith('/check-direct-generator-source-model.mjs')) console.log(generatorControls()+' finite authored native direct-generator tapes')
