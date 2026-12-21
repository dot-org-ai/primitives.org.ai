import assert from 'node:assert/strict'
import { stepClosureAddition as step } from '../../../b6c54c06/experiments/durable-follow-up/closure-transition.mjs'
const recipe=['argument-reply','delta','reply']
const m=BigInt(Number.MAX_SAFE_INTEGER)
let count=0
for(const cell of [-m,-1n,0n,m-19998n,m-19997n,m-1n,m]){
  for(const a of [0,1,9999]) for(const reply of [0,1,9999]){
    const expected=cell+BigInt(a)+BigInt(reply)
    if(expected>m) assert.throws(()=>step(recipe,Number(cell),a,'fulfill',reply),/Invalid modeled scalar update/)
    else {
      const out=step(recipe,Number(cell),a,'fulfill',reply)
      assert.equal(out.kind,'return')
      assert.deepEqual([BigInt(out.value),BigInt(out.write.before),BigInt(out.write.after)],[expected,cell,expected])
    }
    assert.deepEqual(step(recipe,Number(cell),a,'reject'),{kind:'reject'})
    assert.throws(()=>step(recipe,Number(cell),a,'reject',reply),/Invalid closure transition input/)
    count+=3
  }
}
for(const invalid of [10000,Infinity,null,'4']) assert.throws(()=>step(recipe,0,1,'fulfill',invalid),/Invalid closure transition input/)
console.log(count+' bounded valid/reject branches + four malformed scalar controls')
