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
  readFileSync(resolve(dir,'lexical-callable-fixtures/controlled-for',name+'.mjs'),'utf8')]))
sources[entry]=sources[entry].replace('n < 4','n < 5').replace('g(total + 0)','g(0 + 0)')
const {envelope}=compileNamespaceSourceMapping(sources,entry)
const machine=createLinkedModuleStepper(envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
const controls=[], iterations=[]
for(let i=0;i<64;i++){
  const row=machine.step()
  if(!row)break
  for(const s of row.signals)if(s.kind==='bounded-ordinary-call'){
    controls.push(s.events.filter(([op])=>op==='for-loop-control').map(e=>e.slice(3)))
    iterations.push(s.events.filter(([op])=>op==='for-iteration').map(e=>e.slice(3)))
  }
}
const trace=[9], nativeControls=[], nativeIterations=[]
const g=n=>{trace.push(n);return n+5}
const f=n=>{
  let total=0
  const control=[],ordinals=[]
  for(let i=0;i<n&&i<3;i++){
    ordinals.push([i,2-i])
    if(i<1){control.push([i,'continue']);continue}
    if(n<5){control.push([i,'break']);break}
    total+=g(i+1)
  }
  nativeControls.push(control);nativeIterations.push(ordinals)
  return g(0)
}
for(const n of [0,3,4])trace.push(f(n))
const latest=f(5)
assert.equal(latest,5)
assert.deepEqual(machine.result().trace.map(([,v])=>v),trace)
assert.deepEqual(controls,nativeControls)
assert.deepEqual(iterations,nativeIterations)
assert.deepEqual(iterations.map(x=>x.length),[0,2,2,3])
assert.throws(()=>compileNamespaceSourceMapping({...sources,[entry]:sources[entry].replace('let i = 0','let i = 1')},entry))
console.log('Same returns, native continue/break ordinals and effects; nonzero init rejected')
