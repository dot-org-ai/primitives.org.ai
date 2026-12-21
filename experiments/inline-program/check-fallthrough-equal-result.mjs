import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=resolve(process.argv[2],'experiments/durable-follow-up')
const load=name=>import(pathToFileURL(resolve(dir,name)))
const {compileNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {createLinkedModuleStepper}=await load('linked-module-envelope.mjs')
const entry='./entry.mjs'
const sources=Object.fromEntries(['entry','side'].map(name=>['./'+name+'.mjs',
  readFileSync(resolve(dir,'lexical-callable-fixtures/conditional-write',name+'.mjs'),'utf8')]))
sources[entry]=sources[entry].replace('return n + 9','return n + 5')
const {envelope}=compileNamespaceSourceMapping(sources,entry)
const machine=createLinkedModuleStepper(envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
const writes=[]
for(let i=0;i<64;i++){
  const row=machine.step()
  if(!row)break
  for(const s of row.signals)if(s.kind==='bounded-ordinary-call')writes.push(s.events.filter(([op])=>op==='set-local').map(e=>e.slice(2)))
}
const trace=[9], g=n=>{trace.push(n);return n+5},h=n=>{trace.push(n);return n+5}
const f=n=>{let value=g(n+1);if(n<2)value=h(n+2);return g(value)}
const taken=f(1);trace.push(taken)
const skipped=f(2);trace.push(skipped)
const latest=f(0)
assert.equal(taken,skipped)
assert.deepEqual(machine.result().trace.map(([,v])=>v),trace)
assert.equal(machine.result().output.value,latest)
assert.deepEqual(writes,[[['value',7,8]],[],[['value',6,7]]])
assert.throws(()=>compileNamespaceSourceMapping({...sources,[entry]:sources[entry].replace('value = h(n + 2)','absent = h(n + 2)')},entry),/assignable let/)
console.log('Equal result 13, distinct selected write; neither arm gains unavailable locals')
