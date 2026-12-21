import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/array-loop-special-completion/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const entry='./entry.mjs'
const compile=code=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:code},entry,{ownedRecords:'owned-special-catch'}))
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const values=new Map([['NaN',NaN],['Infinity',Infinity],['-Infinity',-Infinity]])
const names=new Map([[NaN,'nan'],[Infinity,'positive-infinity'],[-Infinity,'negative-infinity']])
const error={kind:'owned-error',name:'TypeError',cause:7}
const runs=[]
for(const fixture of ['nan','positive-infinity','negative-infinity','mixed','mixed-positive','mixed-negative']){
  const alternate=['mixed-positive','mixed-negative'].includes(fixture)
  let code=readFileSync(new URL((alternate?'mixed':fixture)+'/emitted/entry.mjs',base),'utf8')
  if(alternate){
    const source=fixture==='mixed-positive'?'Infinity':'-Infinity'
    code=code.replace('Promise.reject(NaN)','Promise.reject('+source+')')
      .replace('Object.is(reason, -Infinity)','Object.is(reason, NaN)')
      .replace('Object.is(reason, NaN)','Object.is(reason, '+source+')')
  }
  const scalar=values.get(/Promise.reject\((NaN|-?Infinity)\)/.exec(code)[1])
  const tag={kind:'number-special',value:names.get(scalar)}
  const strict=/if \(reason === reason\)\s+observe\((\d+)\)/.exec(code)
  assert(strict)
  const decisions=[...code.matchAll(/if \(Object.is\(reason, (NaN|-?Infinity)\)\)\s+(?:\{\s+)?observe\((\d+)\);(\s+continue;)?/g)]
  assert.equal(decisions.filter(m=>Object.is(scalar,values.get(m[1]))).length,1)
  const [, , marker,advance]=decisions.find(m=>Object.is(scalar,values.get(m[1])))
  const wants=[5,...(scalar===scalar?[Number(strict[1])]:[]),Number(marker),70,71,...(advance?[8,Number(strict[1]),70,71]:[])]
  const env=compile(code), m=createLinkedModuleStepper(env,port), steps=[]
  for(let step;(step=m.step());)steps.push(step)
  const result=m.result()
  assert.deepEqual(result.trace.map(([,v])=>v),wants)
  assert.deepEqual(result.rejection,advance?error:tag)
  assert.equal(result.output,undefined)
  const bound=steps.filter(s=>s.after.ownedLoop?.catcher).map(s=>s.after.ownedLoop.catcher.bound)
  assert.deepEqual(bound,advance?[tag,{...error,identity:entry+':first'}]:[tag])
  if(!alternate){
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
const old=readFileSync(new URL('nan/emitted/entry.mjs',base),'utf8')
assert.throws(()=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:old},entry,{ownedRecords:'owned-exact-catch'})),/Invalid bounded owned async/)
console.log('6 actual special Number histories, 4 native controls; same public mixed ±Infinity with distinct private tapes')
