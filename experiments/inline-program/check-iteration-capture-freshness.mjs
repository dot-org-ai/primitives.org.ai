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
  readFileSync(resolve(dir,`lexical-callable-fixtures/iteration-captures/${name}.mjs`),'utf8')]))
sources[entry]=sources[entry].replace(/\bfirst\b/g,'left').replace(/\bsecond\b/g,'right')
 .replace('const f =','const h = (n) => { observe(n); return n + 9 }\nconst f =')
 .replace('g(right())','h(right())').replace('observe(f(0))','observe(f(2))\nobserve(f(0))')
const {envelope}=compileNamespaceSourceMapping(sources,entry)
const m=createLinkedModuleStepper(envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
const reads=[]
for(let i=0;i<64;i++){
  const row=m.step()
  if(!row)break
  for(const s of row.signals)if(s.kind==='bounded-ordinary-call')
    reads.push(s.events.filter(([op])=>op==='read-iteration-cell').map(e=>e.slice(2)))
}
const trace=[9],g=n=>{trace.push(n);return n+5},h=n=>{trace.push(n);return n+9}
const f=n=>{
  let left,right
  for(let i=0;i<2;i++){if(i===0)left=()=>i;else right=()=>i}
  return g(left())+h(right())
}
trace.push(f(2));trace.push(f(0))
const latest=f(3)
assert.equal(latest,15)
assert.deepEqual(m.result().trace.map(([,v])=>v),trace)
assert.equal(m.result().output.value,latest)
assert.deepEqual(reads,Array.from({length:3},()=>[['left',0],['right',1]]))
assert.throws(()=>compileNamespaceSourceMapping({...sources,[entry]:sources[entry].replace('right = () => i','right = () => n')},entry),/owned captured-cell calls/)
console.log('Later calls independently retain 0 and 1 after their loops; no shared final counter')
