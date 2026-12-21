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
  readFileSync(resolve(dir,'lexical-callable-fixtures/strict-arguments',name+'.mjs'),'utf8')]))
const source=sources[entry].replace('n = n + 10','n = n + 4')
const actual=[]
for (const undefinedActual of [false,true]) {
  const js=source.replace('export const latest = undef(0)',`export const latest = ${undefinedActual?'undef':'missing'}(0)`)
  const {envelope}=compileNamespaceSourceMapping({...sources,[entry]:js},entry)
  const machine=createLinkedModuleStepper(envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
  const signals=[]
  for(let i=0;i<64;i++) {
    const step=machine.step()
    if(!step)break
    signals.push(...step.signals)
  }
  const nativeTrace=[]
  const inspect=function(n) {
    n=n+4
    nativeTrace.push(arguments[0])
    return n+arguments.length+(arguments[1]===undefined?(1 in arguments?100:0):200)
  }
  const expected=undefinedActual?inspect(1,void 0):inspect(1)
  const {output,trace}=machine.result()
  assert.equal(trace.at(-1)[1],nativeTrace[0])
  assert.equal(output.value,expected)
  const [{events}]=signals.filter(s=>s.kind==='bounded-ordinary-call').slice(-1)
  assert.deepEqual(events.filter(([kind])=>['argument-rest','set-parameter','observe'].includes(kind)),[
    ['argument-rest',entry+':inspect',undefinedActual?[1,{kind:'undefined'}]:[1]],
    ['set-parameter',entry+':inspect',0,1,5],['observe',entry+':inspect',1],
  ])
  actual.push(output.value)
}
assert.deepEqual(actual,[6,107])
console.log('Omission versus explicit undefined changes count/ownership; argument zero remains 1 after formal becomes 5')
