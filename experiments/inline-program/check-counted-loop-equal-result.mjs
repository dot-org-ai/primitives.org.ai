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
  readFileSync(resolve(dir,'lexical-callable-fixtures/ordinary-for',name+'.mjs'),'utf8')]))
sources[entry]=sources[entry].replace('g(total + 0)','g(0 + 0)').replace('latest = f(2)','latest = f(1)')
const {envelope}=compileNamespaceSourceMapping(sources,entry)
const machine=createLinkedModuleStepper(envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
const events=[]
for(let i=0;i<64;i++){
  const row=machine.step()
  if(!row)break
  for(const s of row.signals)if(s.kind==='bounded-ordinary-call')
    events.push(s.events.filter(([op])=>op==='for-iteration').map(event=>event.slice(3)))
}
const trace=[9], iterations=[], ret=[], g=n=>{trace.push(n);return n+5}
const f=n=>{
  let total=0
  const ordinals=[]
  for(let i=0;i<n&&i<3;i++){ordinals.push([i,2-i]);total+=g(i+1)}
  iterations.push(ordinals)
  return g(0)
}
for(const n of [0,3,4]){ret.push(f(n));trace.push(ret.at(-1))}
const latest=f(1)
assert.deepEqual([...ret,latest],[5,5,5,5])
assert.deepEqual(events,iterations)
assert.deepEqual(iterations.map(rank=>rank.length),[0,3,3,1])
assert.deepEqual(machine.result().trace.map(([,value])=>value),trace)
assert.equal(machine.result().output.value,latest)
assert.throws(()=>compileNamespaceSourceMapping({...sources,[entry]:sources[entry].replace('g(0 + 0)','g(i + 0)')},entry),/bounded expression tree/)
console.log('Equal return across zero, partial and capped; native effects and iteration ordinals agree')
