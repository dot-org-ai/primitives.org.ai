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
  readFileSync(resolve(dir,'lexical-callable-fixtures/rest-spread',name+'.mjs'),'utf8')]))
sources[entry]=sources[entry].replace(/\bvalues\b/g,'rest').replace('target(g(n + 1), ...rest)','target(g(n + 2), ...rest)')
const {envelope}=compileNamespaceSourceMapping(sources,entry)
const machine=createLinkedModuleStepper(envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
const forwarded=[]
for(let i=0;i<64;i++){
  const row=machine.step()
  if(!row)break
  for(const s of row.signals)if(s.kind==='bounded-ordinary-call')
    forwarded.push(s.events.find(([kind])=>kind==='argument-spread-rest')[2])
}
const trace=[9], actuals=[]
const g=n=>{trace.push(n);return n+5}
const target=(n,...rest)=>{trace.push(n);actuals.push([n,...rest.map(x=>x===undefined?{kind:'undefined'}:x)]);return n+rest.length+(rest[0]===undefined?(0 in rest?100:0):200)}
const relay=(n,...rest)=>target(g(n+2),...rest)
trace.push(relay(2))
trace.push(relay(2,void 0))
trace.push(relay(2,void 0,g(4)))
const latest=relay(1,void 0,g(3))
assert.deepEqual(forwarded,actuals)
assert.deepEqual(machine.result().trace.map(([,v])=>v),trace)
assert.equal(machine.result().output.value,latest)
assert.throws(()=>compileNamespaceSourceMapping({...sources,[entry]:sources[entry].replace('g(n + 2), ...rest)','g(n + 2), ...n)')},entry),/own lexical rest spread/)
console.log('Shadowed rest name retains exact raw slots and new fixed-prefix observations')
