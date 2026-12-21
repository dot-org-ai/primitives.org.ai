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
  readFileSync(resolve(dir,`lexical-callable-fixtures/switch-label/${name}.mjs`),'utf8')]))
sources[entry]=sources[entry].replace(/\bouter\b/g,'escape').replace('return g(total)','return g(0 + 0)')
const {envelope}=compileNamespaceSourceMapping(sources,entry)
const machine=createLinkedModuleStepper(envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
const controls=[]
for(let i=0;i<64;i++){
  const step=machine.step()
  if(!step)break
  for(const s of step.signals)if(s.kind==='bounded-ordinary-call')
    controls.push(s.events.filter(([op])=>['consume-label-break','switch-break'].includes(op)).map(([kind,,target])=>[kind,target]))
}
const trace=[9],g=n=>{trace.push(n);return n+5}
const f=n=>{
  let total=0
  escape:{
    switch(n){
      case 0:total=g(1);break escape
      case 1:total=g(2);break
      default:total=g(3)
    }
    total=g(total+10)
  }
  return g(0)
}
const labeled=f(0);trace.push(labeled)
const plain=f(1);trace.push(plain)
const latest=f(2)
assert.equal(labeled,plain)
assert.equal(latest,5)
assert.deepEqual(machine.result().trace.map(([,v])=>v),trace)
assert.equal(machine.result().output.value,latest)
assert.deepEqual(controls,[[['consume-label-break','escape']],[['switch-break',1]],[]])
assert.throws(()=>compileNamespaceSourceMapping({...sources,[entry]:sources[entry].replace('break escape','break wrong')},entry),/Invalid bounded break target/)
console.log('Equal terminal values preserve native suffix only for switch-local or normal completion')
