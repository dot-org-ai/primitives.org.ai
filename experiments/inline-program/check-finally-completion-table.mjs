import assert from 'node:assert/strict'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const root=resolve(process.argv[2]??'')
const {completeFinally,normalCompletion,returnCompletion,throwCompletion}=await import(
 pathToFileURL(join(root,'experiments/durable-follow-up/language-completion.mjs')).href)
assert.deepEqual(normalCompletion(),{kind:'normal'})
assert.deepEqual(returnCompletion(7),{kind:'return',value:7})
assert.deepEqual(throwCompletion({reason:'number',value:7}),{kind:'throw',reason:'number',value:7})

// Rows and columns: normal, return, source throw, fixture rejection, break, continue.
// P selects the pending record, C selects cleanup. Deliberately reuse scalar 7.
const expected=['PCCCCC','PCCCCC','PCCCCC','PCCCCC','PCCCCC','PCCCCC']
const candidates=()=>[
 {kind:'normal'},
 {kind:'return',value:7},
 {kind:'throw',reason:'number',value:7},
 {kind:'fixture-rejection',site:2,value:7},
 {kind:'break'}, {kind:'continue'},
].map(record=>Object.freeze(record))
const pending=candidates(), cleanup=candidates()
function evaluate(select){
 let matched=0
 for(const [p,record] of pending.entries())for(const [c,final] of cleanup.entries()){
  assert.strictEqual(select(record,final),expected[p][c]==='P'?record:final)
  matched++
 }
 return matched
}
assert.equal(evaluate(completeFinally),36)
assert.throws(()=>evaluate((p,c)=>p),assert.AssertionError)
assert.throws(()=>evaluate((p,c)=>c),assert.AssertionError)
assert.throws(()=>evaluate((p,c)=>c.value!==undefined&&c.value===p.value?p:completeFinally(p,c)),assert.AssertionError)
console.log('36 representative kind pairs matched the independent table; 3 deliberate mutant selectors rejected')
