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
  readFileSync(resolve(dir,'lexical-callable-fixtures/ordinary-switch',name+'.mjs'),'utf8')]))
sources[entry]=sources[entry].replace('return g(value + 0)','return g(0 + 0)')
const {envelope}=compileNamespaceSourceMapping(sources,entry)
const machine=createLinkedModuleStepper(envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
const switches=[]
for(let i=0;i<64;i++){
  const row=machine.step()
  if(!row)break
  for(const sig of row.signals)if(sig.kind==='bounded-ordinary-call')
    switches.push(sig.events.filter(([op])=>op.startsWith('switch-')).map(([op,,...args])=>[op,...args]))
}
const trace=[9],g=n=>{trace.push(n);return n+5},h=n=>{trace.push(n);return n+9}
let evaluated=0
const f=n=>{
  let value=0
  const key=()=>{evaluated++;return g(n)}
  switch(key()){
    case 6: value=h(value+1)
    case 7: value=h(value+2);break
    default: value=g(value+3)
  }
  return g(0)
}
const fall=f(1); trace.push(fall)
const direct=f(2); trace.push(direct)
const latest=f(0)
assert.equal(fall,direct)
assert.equal(evaluated,3)
assert.deepEqual(machine.result().trace.map(([,v])=>v),trace)
assert.equal(machine.result().output.value,latest)
assert.deepEqual(switches,[
 [['switch-select',6,6],['switch-case',6],['switch-case',7],['switch-break',7]],
 [['switch-select',7,7],['switch-case',7],['switch-break',7]],
 [['switch-select',5,null],['switch-case',null]],
])
console.log('Equal returns do not erase native effect order or once-only case selection')
