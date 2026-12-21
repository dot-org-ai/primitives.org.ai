import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=resolve(process.argv[2],'experiments/durable-follow-up')
const load=name=>import(pathToFileURL(resolve(dir,name)))
const {compileNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {createLinkedModuleStepper}=await load('linked-module-envelope.mjs')
const entry='./entry.mjs'
const rows={}
for(const form of ['for','while']){
  const sources=Object.fromEntries(['entry','side'].map(name=>['./'+name+'.mjs',
    readFileSync(resolve(dir,`lexical-callable-fixtures/ordinary-${form}`,name+'.mjs'),'utf8')]))
  sources[entry]=sources[entry].replace(/g\(total \+ (?:remaining|0)\)/,'g(0 + 0)')
  const {envelope}=compileNamespaceSourceMapping(sources,entry)
  const machine=createLinkedModuleStepper(envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
  const counters=[]
  for(let steps=0;steps<64;steps++){
    const row=machine.step()
    if(!row)break
    for(const s of row.signals)if(s.kind==='bounded-ordinary-call')
      counters.push(s.events.filter(([op])=>op===(form==='for'?'for-iteration':'while-decrement')).map(e=>e[3]))
  }
  const trace=[9], own=[], g=n=>{trace.push(n);return n+5}
  const f=n=>{
    let total=0
    const ord=[]
    if(form==='for')for(let i=0;i<n&&i<3;i++){ord.push(i);total+=g(i+1)}
    else {let remaining=n<3?n:3;while(0<remaining){ord.push(remaining);total+=g(remaining);remaining--}}
    own.push(ord)
    return g(0)
  }
  for(const n of [0,3,4])trace.push(f(n))
  const latest=f(2)
  assert.equal(latest,5)
  assert.deepEqual(machine.result().trace.map(([,v])=>v),trace)
  assert.equal(machine.result().output.value,latest)
  assert.deepEqual(counters,own)
  rows[form]=trace.slice(3,6)
}
assert.deepEqual(rows,{for:[1,2,3],while:[3,2,1]})
console.log('Shared evaluation does not erase opposite native order; both return 5')
