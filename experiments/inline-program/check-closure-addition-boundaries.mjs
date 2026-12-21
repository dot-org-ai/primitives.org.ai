import assert from 'node:assert/strict'
import { stepClosureAddition } from '../../../7f2d5c83/experiments/durable-follow-up/closure-transition.mjs'

const max = BigInt(Number.MAX_SAFE_INTEGER)
let checked = 0
for (const initial of [-max, -max+1n, -1n, 0n, 1n, 17n, max-9999n, max-1n, max]) {
  for (const increment of [0n, 1n, 2n, 5n, 9999n]) {
    const next = initial + increment
    for (const delta of [Number(increment), ['argument', 'delta']]) {
      const args = [delta, Number(initial), Array.isArray(delta)?Number(increment):undefined]
      assert.deepEqual(stepClosureAddition(...args,'reject'),{kind:'reject'})
      if(next > max) assert.throws(()=>stepClosureAddition(...args,'fulfill'),/Invalid modeled scalar update/)
      else {
        const actual=stepClosureAddition(...args,'fulfill')
        assert.equal(actual.kind,'return')
        assert.equal(BigInt(actual.value),next)
        assert.deepEqual([BigInt(actual.write.before),BigInt(actual.write.after)],[initial,next])
      }
      checked+=2
    }
  }
}
assert.throws(()=>stepClosureAddition(['argument','delta'],0,undefined,'reject'),/Invalid closure transition input/)
assert.throws(()=>stepClosureAddition(1,Number.MAX_SAFE_INTEGER+1,undefined,'reject'),/Invalid closure transition input/)
assert(Object.is(stepClosureAddition(['argument','delta'],-0,-0,'fulfill').value,-0))
assert(Object.is(stepClosureAddition(['argument','delta'],-0,+0,'fulfill').value,+0))
console.log(checked+' exact-integer finish/reject cases, two input refusals, two zero-sign cases')
