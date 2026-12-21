import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/array-loop-symbol-completion/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const entry='./entry.mjs'
const compile=code=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:code},entry,{ownedRecords:'owned-symbol-catch'}))
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const opaque={kind:'opaque-owned-symbol'}
const label=id=>({...opaque,identity:entry+':'+id})
function model(code){
  const [,at,a,b]=/item === (\d+) \? Promise.reject\((first|second)\) : Promise.reject\((first|second)\)/.exec(code)
  const descriptions=[...code.matchAll(/const (first|second) = Symbol\('([^']+)'\);/g)]
  assert.equal(descriptions.length,2)
  assert.equal(descriptions[0][2],descriptions[1][2])
  const keyIdentity=new Map(descriptions.map(m=>[m[1],{}]))
  const slots=new Map([...code.matchAll(/\[(first|second)\]: (\d+)/g)].map(m=>[keyIdentity.get(m[1]),Number(m[2])]))
  assert.equal(slots.size,2)
  const cases=new Map([...code.matchAll(/if \(reason === (first|second)\)\s*(\{[^}]+\}|observe\(table\[reason\]\);)/g)].map(m=>[m[1],m[2]]))
  const trace=[],catches=[]
  let rethrow
  for(const item of [5,8]){
    const id=item===Number(at)?a:b
    catches.push(label(id));trace.push(item)
    const block=cases.get(id)
    assert(block.includes('observe(table[reason])'))
    trace.push(slots.get(keyIdentity.get(id)),70,71)
    if(!block.includes('continue')){rethrow=label(id);break}
  }
  return {trace,catches,rethrow}
}
const runs=[]
for(const name of ['first','second','sym-first','sym-second']){
  const symmetric=name.startsWith('sym-')
  let code=readFileSync(new URL((symmetric?'first':name)+'/emitted/entry.mjs',base),'utf8')
  if(name==='sym-second'){
    code=code.replace('item === 5 ? Promise.reject(first) : Promise.reject(second)','item === 5 ? Promise.reject(second) : Promise.reject(first)')
      .replace('[first]: 7, [second]: 9','[first]: 9, [second]: 7')
  }
  const want=model(code), env=compile(code), m=createLinkedModuleStepper(env,port), steps=[]
  for(let step;(step=m.step());)steps.push(step)
  const result=m.result(), all=steps.flatMap(s=>s.signals)
  assert.deepEqual(result.trace.map(([,v])=>v),want.trace)
  assert.deepEqual(result.rejection,opaque)
  assert.equal(result.output,undefined)
  assert.deepEqual(all.filter(s=>s.kind==='owned-loop-catch').map(s=>s.value),want.catches)
  assert.deepEqual(steps.filter(s=>s.after.ownedLoop?.catcher).map(s=>s.after.ownedLoop.catcher.bound),want.catches)
  assert.deepEqual(steps.find(s=>s.after.ownedLoop?.cleanup?.pending.kind==='throw').after.ownedLoop.cleanup.pending.value,want.rethrow)
  assert.deepEqual(all.find(s=>s.kind==='owned-loop-propagate-rejection').value,want.rethrow)
  const tmp=mkdtempSync(join('/tmp','esm-record-catch-'))
  try{
    // Separate native harness receives identity via private Map registration, never
    // portable source or exported raw rejection.
    writeFileSync(join(tmp,'entry.mjs'),code
      .replace('for (const item of rows)','globalThis.capture(first,second);\nfor (const item of rows)'))
    writeFileSync(join(tmp,'observe.mjs'),"const trace=[], ids=new Map; globalThis.observe=v=>trace.push(v); globalThis.capture=(a,b)=>{ids.set(a,'first');ids.set(b,'second')}; try{await import('./entry.mjs');}catch(e){console.log(JSON.stringify({trace,identity:ids.get(e)}));}")
    const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',join(tmp,'observe.mjs')],{timeout:2000,maxBuffer:8192}))
    assert.deepEqual(native,{trace:want.trace,identity:want.rethrow.identity.split(':').at(-1)})
  }finally{rmSync(tmp,{recursive:true,force:true})}
  const witness={format:linkedReplayWitnessFormat,envelope:env,prefix:JSON.parse(JSON.stringify(steps))}
  assert.deepEqual(replayLinkedModulePrefix(env,witness,port).result,result)
  runs.push({result,env,witness,rethrow:want.rethrow})
}
const [a,b]=runs.slice(-2)
assert.deepEqual(a.result,b.result)
assert.notDeepEqual(a.rethrow,b.rethrow)
assert.throws(()=>replayLinkedModulePrefix(b.env,{...b.witness,prefix:a.witness.prefix},port),/mismatch/i)
console.log('4 genuine linked and Node identity tapes; same-description own Symbol slot reads and equal complete public results cannot swap owned history')
