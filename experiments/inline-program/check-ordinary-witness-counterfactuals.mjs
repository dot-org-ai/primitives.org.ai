import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const dir=resolve(process.argv[2],'experiments/durable-follow-up')
const load=name=>import(pathToFileURL(resolve(dir,name)))
const {compileNamespaceSourceMapping,verifyNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {createOrdinaryTranslationWitness:create,verifyOrdinaryTranslationWitness:verify}=await load('ordinary-translation-witness.mjs')
const module='./entry.mjs',binding='pick',options={module,binding}
const javascript=(init,result)=>`import './side.mjs';
const pick = (n) => { const slot = ${init}; return ${result}; };
export const latest = pick(3);
`
const emit=source=>compileNamespaceSourceMapping({[module]:source,'./side.mjs':'observe(9);'},module).envelope
const configs=[
 ["folded literal","n + 0","2 + 3","5"],
 ["dormant insertion","n + 0","n < 4 ? n : slot","n < 4 ? n : slot + 0"],
 ["reordered arms","n + 0","n < 4 ? n : slot","n < 4 ? slot : n"],
 ["reordered addition","n + 1","n + slot","slot + n"],
 ["inserted conditional","n + 0","n < 4 ? n : slot","n < 4 ? n < 4 ? n : n : slot"],
]
const refused = fn => assert.throws(fn,/ordinary translation/i)
for(const [id,init,result,alternate] of configs){
 const source=javascript(init,result), sibling=javascript(init,alternate)
 const good=emit(source),wrong=emit(sibling)
 assert.notDeepEqual(good,wrong,id)
 const witness=create(source,good,options)
 assert.notEqual(verify(source,good,options,witness),false)
 refused(()=>verify(source,wrong,options,witness))
 refused(()=>verify(sibling,good,options,witness))
 // A real derivation from the wrong source is not a reusable capability.
 const validElsewhere=create(sibling,wrong,options)
 refused(()=>verify(source,wrong,options,validElsewhere))
 refused(()=>verify(source,good,{module,binding:'latest'},witness))
}
const exact=javascript('n + 0','n < 4 ? n : slot')
const outside=exact+'observe(11);\n'
const originalSources={[module]:exact,'./side.mjs':'observe(9);'}
const changedSources={...originalSources,[module]:outside}
const original=compileNamespaceSourceMapping(originalSources,module)
const changed=compileNamespaceSourceMapping(changedSources,module)
assert.notDeepEqual(changed.envelope,original.envelope)
const narrow=create(exact,original.envelope,options)
assert.deepEqual(verify(outside,changed.envelope,options,narrow),narrow)
// Exact source mapping, unlike this certificate, requires the rest of the source.
assert.throws(()=>verifyNamespaceSourceMapping(changedSources,module,original),/mismatch/i)
console.log(`${configs.length} exact structural challenge cases; no source execution or authority assertion`)
