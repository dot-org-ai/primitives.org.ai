import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const base=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileNamespaceSourceMapping}=await import(new URL('linked-source-manifest.mjs',base))
const {createLinkedModuleStepper}=await import(new URL('linked-module-envelope.mjs',base))
const {createOrdinaryTranslationWitness:create,verifyOrdinaryTranslationWitness:verify}=await import(new URL('ordinary-translation-witness.mjs',base))
const module='./entry.mjs', selector={module,binding:'pick'}
const actual=(arg,delta)=>{
  const source=`import './side.mjs';
const pick = (n) => { const slot = n + 0; return n < 3 ? n : slot + ${delta}; };
export const latest = pick(${arg});`
  const envelope=compileNamespaceSourceMapping({[module]:source,'./side.mjs':'observe(9);'},module).envelope
  const machine=createLinkedModuleStepper(envelope,{exportRead:{module,export:'latest',cell:module+':latest',type:'number'}})
  while(machine.step()){}
  return {source,envelope,output:machine.result().output.value}
}
for(const [arg,delta,want] of [[2,1,2],[2,2,2],[3,1,4],[3,2,5]])assert.equal(actual(arg,delta).output,want)
const a=actual(2,1), b=actual(2,2)
assert.equal(a.output,b.output)
const witness=create(a.source,a.envelope,selector)
assert.deepEqual(verify(a.source,a.envelope,selector,witness),witness)
assert.throws(()=>verify(a.source,b.envelope,selector,witness),/target relation mismatch/)
console.log('Two well-typed admitted sources agree at argument 2, disagree at 3; qualified certificate refuses accidental agreement')
