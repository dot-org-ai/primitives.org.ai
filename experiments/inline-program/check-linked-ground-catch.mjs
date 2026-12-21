import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/array-loop-ground-completion/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const entry='./entry.mjs'
const compile=code=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:code},entry,{ownedRecords:'owned-ground-catch'}))
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const error={kind:'owned-error',name:'TypeError',cause:7}
function readAtom(text){
  if(/^\d+n$/.test(text))return BigInt(text.slice(0,-1))
  if(/^\d+$/.test(text))return Number(text)
  assert(/^'[^']*'$/.test(text))
  return text.slice(1,-1).replace(/\\u([0-9a-fA-F]{4})/g,(_,hex)=>String.fromCharCode(Number.parseInt(hex,16)))
}
const repr=x=>typeof x==='bigint'?{kind:'bigint',value:String(x)}:x
const runs=[]
for(const [fixture,edit] of [['bigint',''],['bigint-cross',''],['string-cross',''],['unicode',''],['specifier',''],['unicode','escape'],['bigint-cross','mix'],['string-cross','mix']]){
  let code=readFileSync(new URL(fixture+'/emitted/entry.mjs',base),'utf8')
  if(edit==='mix')code=code.replace('observe(62);','observe(62); continue;')
  if(edit==='escape')code=code.replace("Promise.reject('é😀')","Promise.reject('\\u00e9\\uD83D\\uDE00')")
  const value=readAtom(/Promise.reject\(([^)]+)\)/.exec(code)[1])
  const tag=repr(value)
  const [,strict]=/if \(reason === ([^)]+)\)\s+observe\(61\)/.exec(code)
  const [,same]=/if \(Object.is\(reason, ([^)]+)\)\)/.exec(code)
  const [,other]=/if \(reason === ([^)]+)\)\s+observe\(63\)/.exec(code)
  assert.equal(value,readAtom(strict))
  assert(Object.is(value,readAtom(same)))
  assert(value!==readAtom(other))
  if(fixture==='unicode'){assert.equal(value,'é😀');assert.notEqual(value,readAtom(other))}
  if(fixture==='bigint'){assert.equal(value,9007199254740993n);assert.notEqual(value,Number(value))}
  const wantTrace=[5,61,62,70,71,...(edit==='mix'?[8,70,71]:[])]
  const env=compile(code), m=createLinkedModuleStepper(env,port), steps=[]
  for(let step;(step=m.step());)steps.push(step)
  const result=m.result()
  assert.deepEqual(result.trace.map(([,v])=>v),wantTrace)
  assert.deepEqual(result.rejection,edit==='mix'?error:tag)
  assert.equal(result.output,undefined)
  const bound=steps.filter(s=>s.after.ownedLoop?.catcher).map(s=>s.after.ownedLoop.catcher.bound)
  assert.deepEqual(bound,edit==='mix'?[tag,{...error,identity:entry+':first'}]:[tag])
  const tmp=mkdtempSync(join('/tmp','esm-ground-'))
  try{
    writeFileSync(join(tmp,'entry.mjs'),code)
    writeFileSync(join(tmp,'observe.mjs'),"const trace=[]; globalThis.observe=v=>trace.push(v); try{await import('./entry.mjs');}catch(e){console.log(JSON.stringify({trace,reason:typeof e==='bigint'?{kind:'bigint',value:String(e)}:e instanceof Error?{kind:'owned-error',name:e.name,cause:e.cause}:e}));}")
    const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',join(tmp,'observe.mjs')],{timeout:2000,maxBuffer:8192}))
    assert.deepEqual(native,{trace:wantTrace,reason:result.rejection})
  }finally{rmSync(tmp,{recursive:true,force:true})}
  const witness={format:linkedReplayWitnessFormat,envelope:env,prefix:JSON.parse(JSON.stringify(steps))}
  assert.deepEqual(replayLinkedModulePrefix(env,witness,port).result,result)
  runs.push({result,env,witness})
}
assert.deepEqual(runs[3].result,runs[5].result)
const [a,b]=runs.slice(-2)
assert.deepEqual(a.result,b.result)
assert.throws(()=>replayLinkedModulePrefix(b.env,{...b.witness,prefix:a.witness.prefix},port),/mismatch/i)
console.log('8 exact native/linked ground payload tapes; lexical escape equivalence and genuine equal public BigInt/string collision')
