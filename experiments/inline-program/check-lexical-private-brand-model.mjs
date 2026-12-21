import assert from 'node:assert/strict'

// Fixed finite class/declaration relation: tokens are private model IDs; names
// printable during audit are never values returned by modeled language evaluation.
export function privateCase({classOf, methodOwner, raw, delta, before}){
  const receiver='object:0'
  const heap={[receiver]:{private:new Map([[classOf+':n',raw]])}}
  const token=methodOwner+':n'
  const owned=heap[receiver].private.has(token)
  const internal=[['brand',receiver,token,owned]]
  if(!owned)return {trace:[before],error:'TypeError',published:false,internal}
  const value=heap[receiver].private.get(token)+delta
  internal.push(['read',receiver,token],['write',receiver,token,value])
  heap[receiver].private.set(token,value)
  return {trace:[before,value],value,published:true,internal}
}
function native({classOf,methodOwner,raw,delta,before}){
  class A {#n; constructor(n){this.#n=n} add(v){this.#n+=v;return this.#n}}
  class B {#n; constructor(n){this.#n=n} add(v){this.#n+=v;return this.#n}}
  const classes={A,B}
  const recv=new classes[classOf](raw), f=classes[methodOwner].prototype.add
  const trace=[before]
  try{const value=f.call(recv,delta);trace.push(value);return {trace,value,published:true}}
  catch(e){return {trace,error:e.name,published:false}}
}
export function brandControls(){
  let n=0
  for(const classOf of ['A','B']) for(const methodOwner of ['A','B'])
  for(const raw of [0,7])for(const delta of [0,2]){
    const i={classOf,methodOwner,raw,delta,before:9}
    const {internal,...expected}=privateCase(i)
    assert.deepEqual(native(i),expected)
    if(classOf!==methodOwner)assert.equal(internal.length,1)
    n++
  }
  const a=privateCase({classOf:'A',methodOwner:'A',raw:7,delta:2,before:9})
  const b=privateCase({classOf:'B',methodOwner:'B',raw:7,delta:2,before:9})
  assert.deepEqual(a.trace,b.trace)
  assert.notDeepEqual(a.internal,b.internal)
  return n
}
if(process.argv[1]?.endsWith('/check-lexical-private-brand-model.mjs')) console.log(brandControls()+' native identity controls across two same-spelled lexical private declarations')
