import assert from 'node:assert/strict'
import {executeSource,executeTarget,lower} from './bounded-queue-model.mjs'

function* syntax(n){
 yield ['return']
 if(n)for(const rest of syntax(n-1))for(const kind of ['init','observe','await'])
  for(const value of [0,1])yield [kind,value,rest]
}
const replies=[]
for(const site of [0,1])for(const n of [0,1,2])for(const v of [0,1])replies.push([site,n,v])
const queues=[[],...replies.map(r=>[r]),...replies.flatMap(x=>replies.map(y=>[x,y]))]
let checks=0
const caught=new Set()
for(const source of syntax(3))for(const q of queues)for(const cell of [null,0,1])for(const ordinal of [0,1]){
 const expected=executeSource(source,cell,ordinal,q)
 const code=lower(source),stack=cell===null?[]:[cell]
 assert.deepEqual(executeTarget(code,stack,ordinal,q),expected)
 checks++
 for(const mutant of ['ignore-ordinal','overwrite-init','early-observe'])if(!caught.has(mutant)){
  try{assert.deepEqual(executeTarget(code,stack,ordinal,q,mutant),expected)}
  catch(e){if(!(e instanceof assert.AssertionError))throw e;caught.add(mutant)}
 }
}
assert.equal(caught.size,3)
assert.equal(checks,243978)
console.log(`${checks} finite source/target state pairs agree; all three mutant interpreters distinguished`)
