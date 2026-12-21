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
  readFileSync(resolve(dir,'lexical-callable-fixtures/strict-default-arguments',name+'.mjs'),'utf8')]))
sources[entry]=sources[entry].replace('inspect(a, b = a + 3)','inspect(first, second = first + 7)').replace('return b +','return second +')
const {envelope}=compileNamespaceSourceMapping(sources,entry)
const machine=createLinkedModuleStepper(envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
const calls=[]
for(let i=0;i<64;i++){
  const row=machine.step()
  if(!row)break
  for(const signal of row.signals)if(signal.kind==='bounded-ordinary-call')calls.push(signal.events)
}
const expected=[], nativeTrace=[9]
const inspect=function(first,second=first+7){
  const raw=Array.from(arguments,x=>x===undefined?{kind:'undefined'}:x)
  const defaults=arguments[1]===undefined?[[1,second]]:[]
  expected.push({raw,defaults})
  nativeTrace.push(arguments.length)
  return second+(arguments[1]===undefined?(1 in arguments?100:0):200)
}
nativeTrace.push(inspect(2))
nativeTrace.push(inspect(2,void 0))
nativeTrace.push(inspect(2,0))
const latest=inspect(1,void 0)
const {output,trace}=machine.result()
assert.deepEqual(trace.map(([,v])=>v),nativeTrace)
assert.equal(output.value,latest)
assert.deepEqual(calls.map(events=>({
  raw:events.find(([kind])=>kind==='argument-tuple')[2],
  defaults:events.filter(([kind])=>kind==='default-parameter').map(([, , idx,v])=>[idx,v]),
})),expected)
assert.deepEqual(expected.slice(0,3),[
  {raw:[2],defaults:[[1,9]]},{raw:[2,{kind:'undefined'}],defaults:[[1,9]]},{raw:[2,0],defaults:[]},
])
console.log('Native raw actuals and initialized formals remain separate after alpha rename')
