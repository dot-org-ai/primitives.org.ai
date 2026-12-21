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
  readFileSync(resolve(dir,'lexical-callable-fixtures/rest-count',name+'.mjs'),'utf8')]))
sources[entry]=sources[entry].replace('return n + rest.length','return n + 0')
const machine=createLinkedModuleStepper(compileNamespaceSourceMapping(sources,entry).envelope,
  {exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
const signals=[]
for(let i=0;i<64;i++) {
  const step=machine.step()
  if(!step) break
  signals.push(...step.signals)
}
const trace=[9]
const observe=x=>trace.push(x), g=n=>{observe(n);return n+5}
const count=(n,...rest)=>{observe(rest.length);return n+0}
const missing=n=>count(g(n+1)), undef=n=>count(g(n+1),void 0)
const both=n=>count(g(n+1),void 0,g(n+2))
const a=missing(1); observe(a)
const b=undef(1); observe(b)
observe(both(1))
const latest=both(0)
assert.equal(a,b)
assert.equal(machine.result().output.value,latest)
assert.deepEqual(machine.result().trace.map(([,v])=>v),trace)
const rest=signals.filter(s=>s.kind==='bounded-ordinary-call').map(s=>s.events.find(([e])=>e==='argument-rest')[2])
assert.deepEqual(rest.slice(0,2),[[7],[7,{kind:'undefined'}]])
console.log('Same numeric result, distinct raw rest length, matching native effects')
