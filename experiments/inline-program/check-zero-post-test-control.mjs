import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=resolve(process.argv[2],'experiments/durable-follow-up')
const load=name=>import(pathToFileURL(resolve(dir,name)))
const {compileNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {createLinkedModuleStepper}=await load('linked-module-envelope.mjs')
const entry='./entry.mjs'
const traces={}
for(const form of ['while','do-while']){
 const sources=Object.fromEntries(['entry','side'].map(name=>['./'+name+'.mjs',
  readFileSync(resolve(dir,`lexical-callable-fixtures/ordinary-${form}`,name+'.mjs'),'utf8')]))
 sources[entry]=sources[entry].replace('g(total + remaining)','g(0 + 0)')
 const paired=compileNamespaceSourceMapping(sources,entry)
 const m=createLinkedModuleStepper(paired.envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
 let first
 for(let steps=0;steps<64;steps++){
  const row=m.step()
  if(!row)break
  first??=row.signals.find(s=>s.kind==='bounded-ordinary-call')
 }
 const native=[9],g=n=>{native.push(n);return n+5}
 const moves=[]
 const f=n=>{
  let remaining=n<3?n:3,total=0
  if(form==='while')while(0<remaining){total+=g(remaining);remaining--}
  else do{total+=g(remaining);moves.push([remaining,remaining-1]);remaining--}while(0<remaining)
  return g(0)
 }
 const zero=f(0);traces[form]=native.slice(1);native.push(zero)
 for(const n of [3,4])native.push(f(n))
 const latest=f(2)
 assert.equal(zero,5)
 assert.deepEqual(m.result().trace.map(([,v])=>v),native)
 assert.equal(m.result().output.value,latest)
 assert.deepEqual(first.events.filter(([op])=>op.endsWith('while-decrement')).map(e=>e.slice(3)),form==='while'?[]:moves.slice(0,1))
}
assert.deepEqual(traces,{while:[0],'do-while':[0,0]})
console.log('Equal zero-input result, but only post-test performs a body observation and live decrement')
