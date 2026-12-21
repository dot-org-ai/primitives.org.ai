import assert from 'node:assert/strict'

export function defineData(current, update, extensible=true){
  if(!current&&!extensible) return {ok:false,descriptor:undefined}
  if(current&&!current.configurable){
    if(update.configurable===true||
      ('enumerable' in update&&update.enumerable!==current.enumerable)||
      (!current.writable&&(update.writable===true||'value' in update&&!Object.is(current.value,update.value))))
      return {ok:false,descriptor:current}
  }
  return {ok:true,descriptor:{value:undefined,writable:false,enumerable:false,configurable:false,...current,...update}}
}
export function descriptorControls(){
  let checked=0
  for(const configurable of [false,true])for(const writable of [false,true])for(const enumerable of [false,true])
  for(const old of [0,-0,7])for(const update of [{},{value:0},{value:-0},{value:7},{value:8},{writable:true},
    {writable:false},{enumerable:true},{enumerable:false},{configurable:true},{configurable:false}]){
    const current={value:old,writable,configurable,enumerable}
    const object={}
    Object.defineProperty(object,'x',current)
    const expected=defineData(current,update)
    assert.equal(Reflect.defineProperty(object,'x',update),expected.ok)
    assert.deepEqual(Object.getOwnPropertyDescriptor(object,'x'),expected.descriptor)
    checked++
  }
  for(const inherited of [false,true]) for(const configurable of [false,true]){
    const current={value:7,configurable,writable:false}
    const root={},object=inherited?Object.create(root):root
    Object.defineProperty(root,'x',current)
    object.before=11
    assert.throws(()=>{object.x=7},TypeError) // SameValue is for define, not [[Set]].
    if(!inherited&&!configurable) assert.throws(()=>{delete object.x},TypeError)
    else assert.equal(delete object.x,true)
    assert.equal(object.before,11)
    assert.equal(object.x,inherited||!configurable?7:undefined)
    checked++
  }
  return checked
}
if(process.argv[1]?.endsWith('/check-data-descriptor-transition.mjs'))console.log(descriptorControls()+' finite native data/strict mutation cases (signed zero model-only unless declared admitted)')
