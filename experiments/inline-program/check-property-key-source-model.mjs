import assert from 'node:assert/strict'

export function keyModel(key) {
  if(typeof key==='string')return 'string:'+key
  if(typeof key==='number')return 'string:'+String(key)
  assert(key.kind==='symbol')
  return key
}
export function keyControls(){
  const a=Object.freeze({kind:'symbol',description:'same'}),b=Object.freeze({kind:'symbol',description:'same'})
  const symbols=new Map([[a,Symbol('same')],[b,Symbol('same')]])
  const cases=[0,-0,1,'0','01','1',-1,'-1',a,b]
  const nativeKey=k=>symbols.get(k)??k
  let count=0
  for(const left of cases)for(const right of cases){
    const model=new Map([[keyModel(left),7],[keyModel(right),11]])
    const native=Object.create(null)
    native[nativeKey(left)]=7;native[nativeKey(right)]=11
    assert.equal(native[nativeKey(left)],model.get(keyModel(left)))
    assert.equal(native[nativeKey(right)],model.get(keyModel(right)))
    count++
  }
  // Independent native control for a conversion that chooses different keys on repeat.
  const original={p:7,q:99},other={p:11}
  let receiver=original,calls=0
  const k={[Symbol.toPrimitive](hint){assert.equal(hint,'string');return ++calls===1?'p':'q'}}
  receiver[k]=(receiver=other,42)
  assert.equal(calls,1)
  assert.equal(original.p,42)
  assert.equal(original.q,99)
  assert.equal(other.p,11)
  return count+1
}
if(process.argv[1]?.endsWith('/check-property-key-source-model.mjs')) console.log(keyControls()+' independent native key/receiver cases')
