import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const [codecRoot, identityRoot] = process.argv.slice(2)
const from=(root,name)=>import(pathToFileURL(resolve(root,'experiments/durable-follow-up',name)))
const {admitSpecialNumber,decodeSpecialNumber,isSpecialNumber}=await from(codecRoot,'portable-special-number.mjs')
const {scalarIdentity}=await from(identityRoot,'portable-scalar-identity.mjs')
const need=x=>assert(x,'not canonical special number data')
const ground=new Map([['nan',NaN],['negative-zero',-0],['zero',0],['undefined',undefined],['null',null],['false',false]])
const slot=(id)=>id==='absent'?{}:{present:true,value:id==='nan'||id==='negative-zero'?
  {kind:'number-special',value:id}:id==='undefined'?{kind:'undefined'}:ground.get(id)}
function restore(s){
  if(!Object.hasOwn(s,'value'))return {present:false}
  if(s.value?.kind==='number-special')return {present:true,value:decodeSpecialNumber(admitSpecialNumber(s.value,need))}
  if(s.value?.kind==='undefined')return {present:true,value:undefined}
  return {present:true,value:s.value}
}
// Explicit small equality table, not a call to the implementation or native oracle.
function theory(mode,a,b){
  const signed=['zero','negative-zero']
  if(a==='nan'||b==='nan')return mode!=='strict'&&a===b
  if(signed.includes(a)&&signed.includes(b))return mode!=='same'||a===b
  return a===b
}
for(const [id,value] of ground){
  const record=restore(JSON.parse(JSON.stringify(slot(id))))
  assert.equal(record.present,true)
  assert(Object.is(record.value,value))
}
assert.deepEqual(restore(JSON.parse(JSON.stringify(slot('absent')))),{present:false})
assert.notDeepEqual(slot('absent'),slot('undefined'))
assert.notDeepEqual(slot('nan'),slot('null'))
assert.notDeepEqual(slot('negative-zero'),slot('zero'))
for(const id of ['nan','negative-zero']){
  const clone=JSON.parse(JSON.stringify(slot(id).value))
  assert.equal(isSpecialNumber(clone),false)
  assert.equal(isSpecialNumber(admitSpecialNumber(clone,need)),true)
}
for(const corrupt of [{kind:'number-special'},{kind:'number-special',value:null},{kind:'number-special',value:'zero'}])
  assert.throws(()=>admitSpecialNumber(corrupt,need))
let pairs=0
for(const [a,x] of ground)for(const [b,y] of ground){
  assert.equal(theory('strict',a,b),x===y)
  assert.equal(theory('same',a,b),Object.is(x,y))
  assert.equal(theory('zero',a,b),new Map([[x,true]]).has(y))
  for(const mode of ['strict','same','zero']){
    const l=restore(JSON.parse(JSON.stringify(slot(a)))),r=restore(JSON.parse(JSON.stringify(slot(b))))
    assert.equal(scalarIdentity(mode,l.value,r.value),theory(mode,a,b))
    pairs++
  }
}
const asyncCatch=async x=>{try{await Promise.reject(x)}catch(e){await Promise.resolve();throw e}}
for(const value of ground.values()){
  const caught=await asyncCatch(value).then(()=>({present:false}),value=>({present:true,value}))
  assert(caught.present)
  assert(Object.is(caught.value,value))
}
console.log(pairs+' independent finite equality controls via exact historical helpers; 6 native awaited catch/rethrow payloads')
