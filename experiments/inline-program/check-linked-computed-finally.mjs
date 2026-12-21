import {finallyProjection} from './check-promise-finally-source.mjs'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'

const id=n=>'./'+n+'.mjs',entry=id('entry'),owner=id('owner'),sibling=id('sibling')
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/computed-finally/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
function native(source,expectedMode){
  const temp=mkdtempSync(join(tmpdir(),'owned-thenable-native-proof-'))
  try{
    mkdirSync(join(temp,expectedMode))
    for(const [name,text] of Object.entries(source))writeFileSync(join(temp,expectedMode,name),text)
    writeFileSync(join(temp,'native.mjs'),readFileSync(new URL('native.mjs',base),'utf8'))
    return JSON.parse(execFileSync('node',['--max-old-space-size=32',join(temp,'native.mjs'),expectedMode],
      {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
  }finally{rmSync(temp,{recursive:true,force:true})}
}
function model(source){
  const first=/Promise.resolve\((\d+)\)\s+.then\(v => \{ observe\(11\); (return v \+|throw) (\d+);/.exec(source)
  const cleanup=/\.finally\(\(\) => \{ observe\((\d+)\); (throw|return)(?: (Promise\.resolve|Promise\.reject)\((\d+)\)| (\d+));/.exec(source)
  assert(first&&cleanup)
  const original=first[2]==='throw'?{kind:'reject',value:+first[3]}:{kind:'fulfill',value:+first[1]+ +first[3]}
  const kind=cleanup[2]==='throw'?'throw':cleanup[3]==='Promise.reject'?'promise-reject':cleanup[3]==='Promise.resolve'?'promise-resolve':'normal'
  return {cleanupKind:kind,marker:+cleanup[1],...finallyProjection(original,kind,Number(cleanup[4]??cleanup[5]))}
}
const histories=[]
for(const [fixture,variant] of [['fulfilled',null],['retained',null],['rejected',null],['thrown',null],['anyreject',null],['retained','cleanup-zero'],['thrown','throw42']]){
  const text=Object.fromEntries([entry,owner,sibling].map(n=>[n,readFileSync(new URL(fixture+'/'+n.slice(2),base),'utf8')]))
  if(variant==='cleanup-zero')text[owner]=text[owner].replace('Promise.resolve(99)','Promise.resolve(0)')
  if(variant==='throw42')text[owner]=text[owner].replace('throw 44','throw 42')
  const relation=model(text[owner])
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(text,entry,{asyncDag:'computed-aggregate-dag'}))
  const m=createLinkedModuleStepper(envelope,port),rows=[]
  for(let r;(r=m.step());)rows.push(r)
  const cleanup=rows.find(row=>row.transitions.some(t=>t[0]==='computed-finally'))
  assert.deepEqual(cleanup.signals.map(s=>s.value.value),[relation.marker])
  assert.equal(cleanup.after.cells.find(c=>c.id===owner+':result').contents.kind,'uninitialized')
  assert.deepEqual(rows.filter(r=>r.job.kind.startsWith('computed-finally-')).map(r=>r.job.kind),
    relation.cleanupKind==='throw'?[]:['computed-finally-thunk','computed-finally-adopt','computed-finally-forward'])
  const actual=m.result(), trace=actual.trace.map(([,x])=>x)
  const chosen=relation.kind==='reject'?32:31
  assert(trace.includes(chosen)&&!trace.includes(chosen===32?31:32))
  assert.equal(trace.indexOf(chosen)>trace.indexOf(24),relation.cleanupKind!=='throw')
  assert.equal(actual.output.value,relation.value)
  assert.deepEqual({trace,latest:actual.output.value},native(text,fixture))
  const length=Math.min(17,rows.length)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(rows.slice(0,length)))}
  const replay=replayLinkedModulePrefix(envelope,witness,port)
  assert.deepEqual(replay.snapshot,rows[length-1].after)
  assert.deepEqual(replay.next,rows[length]??null)
  histories.push({actual,envelope,witness})
}
const [,retained,rejected,,,zero,thrown]=histories
assert.deepEqual(retained.actual,zero.actual)
assert.equal(rejected.actual.output.value,thrown.actual.output.value)
assert.notDeepEqual(rejected.actual.trace,thrown.actual.trace)
for(const [a,b] of [[retained,zero],[rejected,thrown]])
  assert.throws(()=>replayLinkedModulePrefix(b.envelope,{...b.witness,prefix:a.witness.prefix},port),/prefix mismatch/)
console.log('7 real computed finally histories, including discarded cleanup value and equal abrupt outputs')
