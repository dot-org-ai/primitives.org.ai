import assert from 'node:assert/strict'
const gate=()=>{
  let release
  const promise=new Promise(r=>{release=r})
  return {promise,release}
}

// Minimal ordinary Array-values relation, no proxy or inherited indexed
// lookup. Scope uses explicit own slots so absence and undefined differ.
export function cursorStep(cursor,heap,owner,ordinal) {
  assert.equal(owner,cursor.owner)
  assert.equal(ordinal,cursor.ordinal)
  const target=heap.get(cursor.target)
  assert(target)
  if(cursor.done||cursor.index>=target.length){
    return {cursor:{...cursor,done:true},event:{done:true,value:undefined}}
  }
  return {cursor:{...cursor,index:cursor.index+1},event:{done:false,value:target.slots[cursor.index]}}
}
async function authored(mode) {
  const target=[7,,9], other=[7,,9], owner='entry'
  const heap=new Map([['target',{length:3,slots:{0:7,2:9}}],['other',{length:3,slots:{0:7,2:9}}]])
  const iterator=target.values(), signal=gate(), observed=[]
  let cursor={owner,target:'target',index:0,ordinal:1,done:false}
  async function execute(){
    observed.push(iterator.next())
    await signal.promise
    observed.push(iterator.next())
  }
  let result=cursorStep(cursor,heap,owner,1)
  cursor=result.cursor
  const expected=[result.event], suspended=execute()
  assert.deepEqual(observed,expected)
  assert.equal(cursor.index,1)
  assert.throws(()=>cursorStep(cursor,heap,'other',1))
  assert.throws(()=>cursorStep(cursor,heap,owner,2))
  if(mode==='mutate'){
    target[1]=8;heap.get('target').slots[1]=8
  }else if(mode==='decoy'){
    other[1]=8;heap.get('other').slots[1]=8
  }else if(mode==='own-undef'){
    target[1]=undefined;heap.get('target').slots[1]=undefined
  }else if(mode==='shrink'){
    target.length=1
    heap.set('target',{length:1,slots:{0:7}})
  }else if(mode==='grow'){
    target[3]=10;heap.get('target').slots[3]=10;heap.get('target').length=4
  }
  result=cursorStep(cursor,heap,owner,1);cursor=result.cursor;expected.push(result.event)
  signal.release()
  await suspended
  assert.deepEqual(observed,expected)
  for(let i=0;i<4;i++){
    result=cursorStep(cursor,heap,owner,1)
    assert.deepEqual(iterator.next(),result.event)
    cursor=result.cursor
  }
  assert(cursor.done)
  target[5]=12;heap.get('target').slots[5]=12;heap.get('target').length=6
  result=cursorStep(cursor,heap,owner,1)
  assert.deepEqual(iterator.next(),result.event)
  assert.equal(result.event.done,true)
  if(mode==='own-undef')assert(Object.hasOwn(target,1))
  if(mode==='decoy')assert(!Object.hasOwn(target,1)&&Object.hasOwn(other,1))
  return expected
}
if(process.argv[1]?.endsWith('/check-live-cursor-await-source.mjs')){
  const modes=['mutate','decoy','own-undef','shrink','grow']
  const comparison=[]
  for(const variant of modes)comparison.push(await authored(variant))
  assert.deepEqual(comparison[1],comparison[2]) // observations equal, own-slot state differs
  assert.notDeepEqual(comparison[0],comparison[1])
  console.log('5 owned native live-cursor await cases: preserved identity/index, fresh read, sticky exhaustion')
}
