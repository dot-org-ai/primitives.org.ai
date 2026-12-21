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
  readFileSync(resolve(dir,'lexical-callable-fixtures/strict-early-return',name+'.mjs'),'utf8')]))
sources[entry]=sources[entry].replace('return n + 9','return n + 11')
const {envelope}=compileNamespaceSourceMapping(sources,entry)
const machine=createLinkedModuleStepper(envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
const calls=[]
for(let i=0;i<64;i++){
  const row=machine.step()
  if(!row)break
  for(const signal of row.signals)if(signal.kind==='bounded-ordinary-call')calls.push(signal.events)
}
const native=[9], g=n=>{native.push(n);return n+5},h=n=>{native.push(n);return n+11}
const inspect=function(a,b=a+3){if(arguments[1]===undefined){const local=g(a+1);return local+b}return h(b+2)}
const missing=inspect(2);native.push(missing)
native.push(inspect(2,void 0))
const supplied=inspect(2,0);native.push(supplied)
const latest=inspect(1,void 0)
assert.equal(missing,supplied)
assert.deepEqual(machine.result().trace.map(([,v])=>v),native)
assert.equal(machine.result().output.value,latest)
assert.deepEqual(calls.map(events=>events.filter(([kind,,name])=>kind==='initialize-local'&&name==='result').length),[1,1,0,1])
assert.deepEqual(native,[9,3,13,3,13,2,13,2])
assert.throws(()=>compileNamespaceSourceMapping({...sources,[entry]:sources[entry].replace('h(b + 2)','result')},entry),/bounded expression tree/)
console.log('Same return 13, distinct native effects and branch-local initialization')
