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
  readFileSync(resolve(dir,`lexical-callable-fixtures/switch-scope/${name}.mjs`),'utf8')]))
for(const selected of [1,2]) {
  const text=sources[entry].replace('let value = 0','let value = 0\n  const inner = 80')
    .replace('observe(f(1))',`observe(f(0))\nobserve(f(${selected}))`)
  assert.throws(()=>compileNamespaceSourceMapping({...sources,[entry]:text},entry),/fresh CaseBlock-only binding/)
  const {envelope}=compileNamespaceSourceMapping({...sources,[entry]:text.replace('const inner = 80','const outer = 80')},entry)
  const machine=createLinkedModuleStepper(envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}})
  const signals=[]
  for(let i=0;i<64;i++){
    const step=machine.step()
    if(!step)break
    signals.push(...step.signals)
  }
  const native=[9],g=n=>{native.push(n);return n+5},h=n=>{native.push(n);return n+9}
  const f=n=>{
    let value=0
    const inner=80
    switch(g(n)){
      case 6:const inner=h(value+1);value=g(inner)
      case 7:value=h(inner+2);break
      default:value=g(value+3)
    }
    return g(value)
  }
  let latest,status='ok'
  try{native.push(f(0));native.push(f(selected));latest=f(0)}catch(err){status=err.name}
  const result=machine.result()
  assert.deepEqual(result.trace.map(([,v])=>v),native)
  assert.deepEqual(native.slice(0,5),[9,0,3,8,13])
  assert.equal(result.status,status)
  assert.equal(result.output?.value,latest)
  if(selected===2){
    assert.equal(status,'ReferenceError')
    assert.equal(Object.hasOwn(result,'output'),false)
    assert.deepEqual(signals.find(s=>s.kind==='uncaught-synchronous-throw').completion.origin,{kind:'switch-case',binding:'inner'})
  }
}
console.log('Prior effects survive; native never reads shadowed outer, and the profile refuses duplicate outer spelling')
