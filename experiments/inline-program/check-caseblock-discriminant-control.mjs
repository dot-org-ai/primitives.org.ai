import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=resolve(process.argv[2],'experiments/durable-follow-up')
const load=name=>import(pathToFileURL(resolve(dir,name)))
const {compileNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {createLinkedModuleStepper}=await load('linked-module-envelope.mjs')
const entry='./tested.mjs'
const sources=Object.fromEntries(['tested','side'].map(name=>['./'+name+'.mjs',
  readFileSync(resolve(dir,`lexical-callable-fixtures/switch-shadow/${name}.mjs`),'utf8')]))
sources[entry]=sources[entry].replace('g(n + 4)','g(n + 6)').replace('case h(1)','case h(2)')
  .replace('export const latest','observe(f(0))\nexport const latest')
const {envelope}=compileNamespaceSourceMapping(sources,entry)
const machine=createLinkedModuleStepper(envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
const signals=[]
for(let i=0;i<64;i++){const row=machine.step();if(!row)break;signals.push(...row.signals)}
const trace=[9],g=n=>{trace.push(n);return n+5},h=n=>{trace.push(n);return n+9}
const f=n=>{
  let x=g(n+6),value=0
  switch(x){
    case h(2):const x=h(value+1);value=g(x+0)
    case h(x+0):value=h(x+2);break
    default:value=g(value+3)
  }
  return g(value+x)
}
let error
try{trace.push(f(0));f(1)}catch(e){error=e.name}
const result=machine.result()
assert.deepEqual(result.trace.map(([,v])=>v),trace)
assert.deepEqual(trace,[9,6,2,1,10,12,32,37,7,2])
assert.equal(result.status,error)
assert.equal(error,'ReferenceError')
assert.equal(Object.hasOwn(result,'output'),false)
assert.deepEqual(signals.find(s=>s.kind==='uncaught-synchronous-throw').completion.origin,{kind:'switch-case',binding:'x'})
console.log('Discriminant uses outer x, fallthrough never evaluates a later test, later search sees CaseBlock TDZ')
