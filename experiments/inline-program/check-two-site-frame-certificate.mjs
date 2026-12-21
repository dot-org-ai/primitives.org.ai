import assert from 'node:assert/strict'

export function ownFrames(sites, initial, writes) {
  assert(sites.length===2&&sites[0]<sites[1]&&writes.length===2)
  const initialFrame={phase:'queued',ordinal:1,site:sites[0],pc:sites[0]+1,raw:initial,constructs:1,arrays:1,
    writes:[],argHistory:[],published:null,rejection:null}
  return {initialFrame,step(frame,{site,ordinal,outcome,scalar}){
    assert.equal(frame.phase,'queued');assert.equal(frame.site,site);assert.equal(frame.ordinal,ordinal)
    assert.equal(typeof outcome,'boolean');assert(Number.isSafeInteger(scalar))
    if(!outcome)return {...frame,phase:'failed',rejection:scalar}
    const raw=writes[ordinal-1],updated={...frame,raw,writes:[...frame.writes,raw],argHistory:[...frame.argHistory,[raw,undefined]]}
    if(ordinal===1)return {...updated,site:sites[1],pc:sites[1]+1,ordinal:2}
    return {...updated,phase:'settling'}
  },settle(frame){
    assert(['failed','settling'].includes(frame.phase))
    return {...frame,phase:'done',published:frame.phase==='failed'?null:frame.raw*3+5}
  }}
}
if(process.argv[1]?.endsWith('/check-two-site-frame-certificate.mjs')){
  let successful=0,abrupt=0,refused=0
  for(const first of [0,7])for(const second of [0,7])for(const mask of [0,1,2,3]){
    const exact=ownFrames([4,8],7,[2,0]), a={site:4,ordinal:1,outcome:Boolean(mask&1),scalar:first}
    const b={site:8,ordinal:2,outcome:Boolean(mask&2),scalar:second}
    const one=exact.step(exact.initialFrame,a)
    const two=one.phase==='queued'?exact.step(one,b):one
    const done=exact.settle(two)
    assert.equal(done.constructs,1);assert.equal(done.arrays,1)
    assert.deepEqual(done.writes,mask===3?[2,0]:(mask&1)?[2]:[])
    assert.equal(done.published,mask===3?5:null)
    if(mask===3)successful++
    else abrupt++
    for(const [frame,event] of [[exact.initialFrame,b],[one,a],[two,b],[exact.initialFrame,{...a,site:8}],[exact.initialFrame,{...a,ordinal:2}]]){
      assert.throws(()=>exact.step(frame,event));refused++
    }
  }
  console.log(JSON.stringify({success:successful,abrupt,wrongPhaseSiteOrOrdinal:refused}))
}
