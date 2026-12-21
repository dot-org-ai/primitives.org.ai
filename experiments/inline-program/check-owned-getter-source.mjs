import assert from 'node:assert/strict'

export function descriptorModel(graph, tape) {
  const signals=[], trace=[]
  let latest, error
  function find(id,key) {
    const seen=new Set()
    for(let owner=id;owner!==null;owner=graph[owner].parent){
      assert(!seen.has(owner))
      seen.add(owner)
      if(Object.hasOwn(graph[owner].fields,key)) return [owner,graph[owner].fields[key]]
    }
    return [null,undefined]
  }
  function read(receiver,key) {
    const [holder,desc]=find(receiver,key)
    if(desc===undefined||desc.kind==='data') return desc?.value
    signals.push(['get',receiver,holder,key])
    const v=read(receiver,desc.operand)
    trace.push(v)
    if(desc.thrown!==undefined) throw desc.thrown
    return v+desc.add
  }
  try{
    for(const [mode,receiver,key,newValue] of tape){
      if(mode==='read') trace.push(read(receiver,key))
      else if(mode==='export') latest=read(receiver,key)
      else if(mode==='observe') trace.push(receiver)
      else if(mode==='write'){
        if(find(receiver,key)[1]?.kind==='get') throw 'TypeError'
        graph[receiver].fields[key]={kind:'data',value:newValue}
        signals.push(['write',receiver,key,newValue])
      } else assert.fail('unsupported operation')
    }
  } catch(e){error=e}
  return {signals,trace,latest,error}
}
const data=value=>({kind:'data',value})
const dontWrite=()=>({base:{parent:null,fields:{p:{kind:'get',operand:'raw',add:1},raw:data(4)}},
  child:{parent:'base',fields:{raw:data(8)}}})
export function getterControls(){
  const native=[]
  const base={get p(){native.push(this.raw);return this.raw+1},raw:4}
  const child={__proto__:base,raw:8}
  assert.equal(child.p,9)
  assert.deepEqual(descriptorModel(dontWrite(),[['export','child','p']]).trace,native)
  native.length=0
  assert.throws(()=>{child.p=99},TypeError)
  const write=descriptorModel(dontWrite(),[['write','child','p',99]])
  assert.equal(write.error,'TypeError')
  assert.deepEqual(write.trace,native)
  assert.deepEqual(write.signals,[])
  return 2
}
if(process.argv[1]?.endsWith('/check-owned-getter-source.mjs')){
  console.log(getterControls()+' native getter controls')
}
