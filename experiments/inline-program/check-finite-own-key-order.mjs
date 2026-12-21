import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

export function orderedKeyModel(ops){
  const birth=new Map()
  ops.forEach(([op,raw],i)=>{
    const key=typeof raw==='number'?String(raw):raw
    if(op==='delete')birth.delete(key)
    else if(!birth.has(key))birth.set(key,i)
  })
  const arrayIndex=key=>typeof key==='string'&&/^(?:0|[1-9][0-9]*)$/.test(key)&&BigInt(key)<4294967295n
  const rank=key=>arrayIndex(key)?0:typeof key==='string'?1:2
  return [...birth.keys()].sort((l,r)=>rank(l)-rank(r)||
    (rank(l)===0?Number(BigInt(l)-BigInt(r)):birth.get(l)-birth.get(r)))
}
export async function ownOrderControls(dir){
  const first={tag:'local',n:0},second={tag:'local',n:1}
  const pool=[first,'4294967295','01',10,2,'4294967294',second,-0,'-1','1.0','a']
  const nativeTokens=new Map([[first,Symbol('same')],[second,Symbol('same')]])
  const nativeKey=k=>nativeTokens.get(k)??k
  const primitive=k=>typeof k==='number'?String(k):k
  let bridge
  if(dir){
    const mod=await import(pathToFileURL(resolve(dir,'experiments/durable-follow-up/owned-property-key.mjs')))
    bridge=mod
  }
  let checked=0
  for(let rotation=0;rotation<pool.length;rotation++)for(const mutated of [0,1,2]){
    const order=pool.slice(rotation).concat(pool.slice(0,rotation))
    const ops=order.map(k=>['set',k])
    const k=order[0]
    if(mutated===1)ops.push(['set',k])
    if(mutated===2)ops.push(['delete',k],['set',k])
    const native=Object.create(null)
    for(const [op,key] of ops)if(op==='delete')delete native[nativeKey(key)];else native[nativeKey(key)]=7
    const expected=orderedKeyModel(ops)
    assert.deepEqual(Reflect.ownKeys(native),expected.map(nativeKey))
    if(bridge){
      const scope=bridge.createOwnedPropertyKeys()
      const tokens=new Map([[first,scope.symbol('same')],[second,scope.symbol('same')]])
      const key=k=>tokens.get(k)??primitive(k)
      const active=new Map()
      for(const [op,k] of ops)if(op==='delete')active.delete(key(k));else active.set(key(k),7)
      assert.deepEqual(bridge.ordinaryOwnPropertyKeys(active.keys(),scope.isSymbol),expected.map(key))
    }
    checked++
  }
  return checked
}
if(process.argv[1]?.endsWith('/check-finite-own-key-order.mjs')) console.log(await ownOrderControls(process.argv[2])+' finite own-key ordering rows')
