import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const dir=resolve(process.argv[2],'experiments/durable-follow-up')
const load=name=>import(pathToFileURL(resolve(dir,name)))
const {compileNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {createLinkedModuleStepper}=await load('linked-module-envelope.mjs')
const entry='./entry.mjs'
const inputs=Object.fromEntries(['entry','side'].map(name=>['./'+name+'.mjs',
  readFileSync(resolve(dir,'lexical-callable-fixtures/rest-index',name+'.mjs'),'utf8')]))
const run=source=>{
  const {envelope}=compileNamespaceSourceMapping({...inputs,[entry]:source},entry)
  const machine=createLinkedModuleStepper(envelope,{exportRead:{module:entry,export:'latest',type:'boolean',cell:entry+':latest'}})
  for(let remaining=64;remaining>0;remaining--) {
    if(!machine.step()) {
      const {output,trace}=machine.result()
      return {latest:output.value,trace}
    }
  }
  assert.fail('fixture exceeded 64 steps')
}
const original=run(inputs[entry])
const changed=run(inputs[entry].replace('read(n + 2, void 0)','read(n + 2)').replace('own(n + 5, void 0)','own(n + 5)'))
const read=(...rest)=>rest[0]===undefined, own=(...rest)=>0 in rest
assert.equal(read(void 0),read())
assert.equal(own(void 0),original.latest)
assert.equal(own(),changed.latest)
assert.notEqual(original.latest,changed.latest)
assert.deepEqual(original.trace,changed.trace)
console.log('Removing undefined leaves read/observation identical but changes the own-slot Boolean')
