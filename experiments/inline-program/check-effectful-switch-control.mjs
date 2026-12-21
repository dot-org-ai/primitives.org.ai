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
  readFileSync(resolve(dir,'lexical-callable-fixtures/tested-switch',name+'.mjs'),'utf8')]))
sources[entry]=sources[entry].replace('case h(5)','case h(6)').replace('return g(value + 0)','return g(0 + 0)')
const {envelope}=compileNamespaceSourceMapping(sources,entry)
const machine=createLinkedModuleStepper(envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
const effects=[]
for(let i=0;i<64;i++){
  const row=machine.step()
  if(!row)break
  for(const sig of row.signals)if(sig.kind==='bounded-ordinary-call')
    effects.push(sig.events.filter(([op])=>['switch-test','switch-case'].includes(op)).map(([op,,index])=>[op,index]))
}
const trace=[9], native=[],g=n=>{trace.push(n);return n+5},h=n=>{trace.push(n);return n+9}
const f=n=>{
  let value=0
  const events=[]
  const test=(i,n)=>{events.push(['switch-test',i]);return h(n)}
  const visit=i=>events.push(['switch-case',i])
  switch(g(n+8)){
    case test(0,4):visit(0);value=h(value+1)
    default:visit(1);value=g(value+2)
    case test(2,6):visit(2);value=h(value+3);break
  }
  native.push(events)
  return g(0)
}
trace.push(f(0))
trace.push(f(1))
const latest=f(2)
assert.deepEqual(machine.result().trace.map(([,v])=>v),trace)
assert.equal(machine.result().output.value,latest)
assert.equal(latest,5)
assert.deepEqual(effects,native)
assert.deepEqual(native.map(r=>r.filter(([op])=>op==='switch-test').map(([,i])=>i)),[[0],[0,2],[0,2]])
assert.deepEqual(native.map(r=>r.filter(([op])=>op==='switch-case').map(([,i])=>i)),[[0,1,2],[1,2],[2]])
console.log('Same result with first match, default miss, and late match; test and body effects independently agree')
