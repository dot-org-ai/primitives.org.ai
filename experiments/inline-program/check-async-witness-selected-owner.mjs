import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=resolve(process.argv[2],'experiments/durable-follow-up')
const load=name=>import(pathToFileURL(resolve(dir,name)))
const {compileNamespaceSourceMapping,verifyNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {createLinkedModuleStepper}=await load('linked-module-envelope.mjs')
const {createAsyncTranslationWitness:create,verifyAsyncTranslationWitness:verify}=await load('async-translation-witness.mjs')
const owner='./left.mjs',right='./right.mjs',entry='./entry.mjs'
const selector={module:owner,factory:'make',closure:'work',result:'sequence'}
const read=name=>readFileSync(resolve(dir,`lexical-callable-fixtures/async-witness/${name}`),'utf8')
const sources=Object.fromEntries([entry,owner,right].map(name=>[name,read(name)]))
const original=compileNamespaceSourceMapping(sources,entry), E=original.envelope
const witness=create(sources[owner],E,selector)
assert.deepEqual(verify(sources[owner],E,selector,witness),witness)
const alternate={...sources,[owner]:sources[owner].replace('reply + 10','reply + 11')}
assert.notEqual(alternate[owner],sources[owner])
const F=compileNamespaceSourceMapping(alternate,entry).envelope
const sibling=create(alternate[owner],F,selector)
assert.throws(()=>verify(sources[owner],F,selector,witness),/expression mismatch/)
assert.throws(()=>verify(sources[owner],F,selector,sibling),/expression mismatch/)
assert.throws(()=>verify(sources[owner],E,selector,{...witness,owner:right}),/witness mismatch/)
assert.throws(()=>verify(sources[owner],E,{...selector,closure:'other'},witness),/async/i)
assert.throws(()=>verify(sources[owner].replace('pause(1)','pause(2)'),E,selector,witness),/owned await/)
const exportRead={module:entry,export:'latest',type:'number',cell:entry+':latest'}
const run=(envelope,value)=>{
 const fixtureReplies=[{owner,occurrence:1,fulfilled:true,value},{owner:right,occurrence:1,fulfilled:true,value:9}]
 const m=createLinkedModuleStepper(envelope,{exportRead,fixtureReplies})
 for(let i=0;i<64;i++)if(!m.step())break
 return m.result()
}
assert.deepEqual(run(E,4),run(F,4))
assert.notDeepEqual(run(E,1),run(F,1))
const invalid=[{owner,occurrence:2,fulfilled:true,value:4},{owner:right,occurrence:1,fulfilled:true,value:9}]
assert.throws(()=>createLinkedModuleStepper(E,{exportRead,fixtureReplies:invalid}),/fixture/i)
// The witness selects only the left owner. A new sibling computation is
// deliberately outside the attestation, even while the whole manifest changes.
const siblingSource={...sources,[right]:sources[right].replace('delta + 10','delta + 11')}
assert.notEqual(siblingSource[right],sources[right])
const changed=compileNamespaceSourceMapping(siblingSource,entry)
assert.deepEqual(verify(sources[owner],changed.envelope,selector,witness),witness)
assert.throws(()=>verifyNamespaceSourceMapping(siblingSource,entry,original),/mismatch/i)
console.log('Same-result dormant change, owner/site/binding substitutions and a stale occurrence do not follow from the witness')
