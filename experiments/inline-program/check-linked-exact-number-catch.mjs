import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/array-loop-exact-completion/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const entry='./entry.mjs'
const compile=code=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:code},entry,{ownedRecords:'owned-exact-catch'}))
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const neg={kind:'number-special',value:'negative-zero'}, error={kind:'owned-error',name:'TypeError',cause:7}
const runs=[]
for(const fixture of ['negative','positive','mixed','mixed-positive']){
  let code=readFileSync(new URL((fixture==='mixed-positive'?'mixed':fixture)+'/emitted/entry.mjs',base),'utf8')
  if(fixture==='mixed-positive')code=code.replace('Promise.reject(-0)','Promise.reject(0)')
    .replaceAll('Object.is(reason, -0)','Object.is(reason, SIGN)')
    .replaceAll('Object.is(reason, 0)','Object.is(reason, -0)')
    .replaceAll('Object.is(reason, SIGN)','Object.is(reason, 0)')
  const scalar=/Promise.reject\((-?0)\)/.exec(code)[1]==='-0'?-0:0
  const tag=Object.is(scalar,-0)?neg:0
  const strict=/if \(reason === 0\)\s+observe\((\d+)\)/.exec(code)
  assert(strict&&scalar===0)
  const decisions=[...code.matchAll(/if \(Object.is\(reason, (-?0)\)\)\s+(?:\{\s+)?observe\((\d+)\);(\s+continue;)?/g)]
  const [, , marker,advance]=decisions.find(m=>Object.is(scalar,m[1]==='-0'?-0:0))
  const wants=[5,Number(strict[1]),Number(marker),70,71,...(advance?[8,70,71]:[])]
  const env=compile(code), m=createLinkedModuleStepper(env,port), steps=[]
  for(let step;(step=m.step());)steps.push(step)
  const result=m.result()
  assert.deepEqual(result.trace.map(([,v])=>v),wants)
  assert.deepEqual(result.rejection,advance?error:tag)
  assert.equal(result.output,undefined)
  const bound=steps.filter(s=>s.after.ownedLoop?.catcher).map(s=>s.after.ownedLoop.catcher.bound)
  assert.deepEqual(bound,advance?[tag,{...error,identity:entry+':first'}]:[tag])
  if(fixture!=='mixed-positive'){
    const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',fileURLToPath(new URL('native.mjs',base)),fixture],{timeout:2000,maxBuffer:8192}))
    assert.deepEqual(native.trace.filter(v=>typeof v==='number'),wants)
    assert.deepEqual(native.rejection,result.rejection)
  }
  const witness={format:linkedReplayWitnessFormat,envelope:env,prefix:JSON.parse(JSON.stringify(steps))}
  assert.deepEqual(replayLinkedModulePrefix(env,witness,port).result,result)
  runs.push({result,env,witness})
}
const [a,b]=runs.slice(-2)
assert.deepEqual(a.result,b.result)
assert.throws(()=>replayLinkedModulePrefix(b.env,{...b.witness,prefix:a.witness.prefix},port),/mismatch/i)
console.log('4 actual exact Number histories, 3 native controls; mixed -0/0 full public result equal and exact tape substitution refused')
