import assert from 'node:assert/strict'
import {expected} from './check-thenable-resolution-source.mjs'

// Narrow proposed induction: on modeled finite terminal action words,
// entering an open latch latches the first action (throw maps to reject).
// Appending another action retains the latch; a thrown body ends the
// observable prefix, while resolving-function duplicates don't end it.
// This is an enumerated model check, not an implementation theorem.
const operations=['resolve','reject','throw'].flatMap(k=>[0,42].map(v=>[k,v]))
function* tapes(n,prior=[]){
  if(n===0){yield prior;return}
  for(const op of operations)yield* tapes(n-1,[...prior,op])
}
let rows=0,appends=0
for(let n=1;n<=4;n++){
  for(const word of tapes(n)){
    const model=expected('callable',word),[kind,value]=word[0]
    assert.deepEqual(model.settled,[kind==='resolve'?'fulfill':'reject',value])
    const firstThrow=word.findIndex(([k])=>k==='throw')
    const effects=word.slice(0,firstThrow<0?word.length:firstThrow+1)
    assert.deepEqual(model.trace.slice(3,-2),effects.map(([k])=>k==='throw'?'throw-body':'callback-'+k))
    rows++
    if(n<4)for(const op of operations){
      const next=expected('callable',[...word,op])
      assert.deepEqual(next.settled,model.settled)
      if(firstThrow>=0)assert.deepEqual(next.trace,model.trace)
      else assert.equal(next.trace.length,model.trace.length+1)
      appends++
    }
  }
}
console.log(JSON.stringify({words:rows,checkedAppends:appends,maxLength:4}))
