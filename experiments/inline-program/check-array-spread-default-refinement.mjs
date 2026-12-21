import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {cursorModel} from './check-array-cursor-source-model.mjs'

const base=w=>pathToFileURL(resolve(w,'experiments/durable-follow-up')+'/')
const dir=base(process.argv[2]), tsDir=base(process.argv[3])
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const {emitTypeScriptModuleArtifact,explicitEmitProfile}=await import(new URL('portable-ts.mjs',tsDir))
const file=n=>readFileSync(new URL('lexical-callable-fixtures/owned-record/array-spread-defaults/'+n,dir),'utf8')
const entry='./entry.mjs',read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const u={kind:'undefined'}, tag=x=>x===undefined?u:x
const source=file('entry.mjs')
function expansion(sparse){
  const input={length:sparse.length,writable:true,indices:Object.keys(sparse).map(i=>({i:+i,configurable:true,value:sparse[i]}))}
  return cursorModel(input,Array(sparse.length+1).fill(['next'])).filter(x=>x[0]==='item').map(x=>x[3])
}
function init(raw){
  const defaults=[]
  const a=raw[0]===undefined?(defaults.push([0,4]),4):raw[0]
  const b=raw[1]===undefined?(defaults.push([1,a+3]),a+3):raw[1]
  return {defaults,value:a+a+b+raw.length}
}
function native(a=4,b=a+3){return a+a+b+arguments.length}
function run(sources,port=read){
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(sources,entry,{ownedRecords:'array-spread-defaults'}))
  const m=createLinkedModuleStepper(envelope,port),prefix=[]
  for(let r;(r=m.step());)prefix.push(r)
  const signals=prefix.flatMap(x=>x.signals),out=m.result()
  const frames=signals.filter(x=>x.kind==='owned-ordinary-frame').map(x=>x.event)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,port).result,out)
  return {out,witness,raw:frames.filter(x=>x[0]==='enter').map(x=>x[2]),
    defaults:frames.filter(x=>x[0]==='default-parameter').map(x=>x.slice(2))}
}
const runs=[]
for(const [text,single] of [[source,4],[source.replace('const short = [4]','const short = [undefined]'),undefined]]){
  const expected=[[undefined,8],[,8],[single],[],[0,0],[single,0],[single]].map(expansion)
  const plan=expected.map(init)
  assert.deepEqual(plan.map(x=>x.value),expected.map(x=>native(...x)))
  const actual=run({[entry]:text})
  const observed=plan.slice(0,-1).map(x=>x.value)
  observed.splice(5,0,0)
  assert.deepEqual(actual.out.trace.map(([,v])=>v),observed)
  assert.equal(actual.out.output.value,plan.at(-1).value)
  assert.deepEqual(actual.raw,expected.map(a=>a.map(tag)))
  assert.deepEqual(actual.defaults,plan.flatMap(x=>x.defaults))
  runs.push(actual)
}
assert.deepEqual(runs[0].out,runs[1].out)
assert.notDeepEqual(runs[0].raw,runs[1].raw)
assert.throws(()=>replayLinkedModulePrefix(runs[1].witness.envelope,{...runs[1].witness,prefix:runs[0].witness.prefix},read),/prefix mismatch/)
const types=Object.fromEntries(['entry','state'].map(n=>['./'+n+'.mts',file('typed/'+n+'.mts')]))
const emitted=emitTypeScriptModuleArtifact(types,{emitProfile:explicitEmitProfile}).moduleArtifact.javascript
for(const n of ['entry','state'])assert.equal(emitted['./'+n+'.mjs'],file('emitted/'+n+'.mjs'))
for(const [key,args] of [['explicitResult',[undefined,8]],['sparseResult',[,8]],['missingResult',[]],['latest',[0,0]]]){
  const actual=run(emitted,{exportRead:{module:entry,export:key,type:'number',cell:entry+':'+key}})
  assert.deepEqual(actual.raw,[[undefined,8],[undefined,8],[],[0,0]].map(a=>a.map(tag)))
  assert.equal(actual.out.output.value,native(...args))
}
console.log('14 JS raw frames, byte-exact checked TypeScript and 4 exported results, equal-scalar differing raw prefix refused')
