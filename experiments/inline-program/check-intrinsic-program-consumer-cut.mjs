import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const base=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const load=name=>import(new URL(name,base))
const {compileStaticGraph}=await load('static-esm-graph.mjs')
const {lowerLinkedModuleEnvelope,createLinkedModuleStepper}=await load('linked-module-envelope.mjs')
const {inspectIntrinsicTlaProgramCutAdapter}=await load('intrinsic-tla-program-cut-adapter.mjs')
const {readIntrinsicTlaProgramCut,encodeIntrinsicTlaProgramCut,createIntrinsicTlaProgramReference}=await import(
  pathToFileURL(resolve(process.env.ORDINARY_PROGRAM_CUT_ROOT,'intrinsic-tla-program-cut.mjs')))
const oldReader=process.env.OLD_INTRINSIC_CUT_ROOT?
  await import(pathToFileURL(resolve(process.env.OLD_INTRINSIC_CUT_ROOT,'intrinsic-tla-program-cut.mjs'))):null
const entry='./entry.mjs', core='./core.mjs', owner='./await.mjs', side='./side.mjs'
const cell=owner+':ready', dest=core+':outcome'
const read=kind=>Object.fromEntries([entry,core,owner,side].map(n=>[n,readFileSync(new URL('intrinsic-tla-program-fixtures/'+kind+'/'+n,base),'utf8')]))
const compile=source=>lowerLinkedModuleEnvelope(compileStaticGraph(source,entry,{asyncDag:'intrinsic-bind-scc',namespaces:true}))
const port={exportRead:{module:entry,export:'latest',cell:dest,type:'number'}}
const uninit=['uninitialized']
for(const [fulfilled,v,sideValue] of [[true,0,13],[false,0,13],[true,13,0],[false,13,0]]){
  const src=read(fulfilled?'success':'rejection')
  src[owner]=src[owner].replace('(7)','('+v+')')
  src[side]=src[side].replace('mark = 9','mark = '+sideValue)
  const env=compile(src),bytes=encodeIntrinsicTlaProgramCut(env)
  if(oldReader)assert.deepEqual(bytes,oldReader.encodeIntrinsicTlaProgramCut(env))
  const snapshot=bytes.slice(), a=createIntrinsicTlaProgramReference(bytes)
  const b=inspectIntrinsicTlaProgramCutAdapter(bytes,{readIntrinsicTlaProgramCut:value=>{
    assert.equal(value,bytes)
    return readIntrinsicTlaProgramCut(value)
  }})
  const m=createLinkedModuleStepper(env,port)
  const start=a.step(), resumed=a.step()
  assert.deepEqual(start.after,{queue:[['resume',owner,1,fulfilled,v]],binding:uninit,dependent:uninit,publishable:false})
  assert(start.events.some(event=>event[0]==='observe'&&event[1]===side&&event[2]===sideValue))
  assert.deepEqual(resumed.after.binding,fulfilled?['number',v]:uninit)
  assert.deepEqual(resumed.after.dependent,uninit)
  assert(!resumed.after.publishable)
  assert.throws(()=>a.result(),/pending intrinsic reaction/)
  const ms=m.step(), mr=m.step()
  for(const prior of [ms,mr]){
    assert.deepEqual(prior.after.cells.find(c=>c.id===dest).contents,{kind:'uninitialized'})
    assert(!prior.signals.some(s=>s.cell===dest||s.module===core||s.module===entry))
  }
  assert.deepEqual(mr.after.cells.find(c=>c.id===cell).contents,fulfilled?{kind:'number',value:v}:{kind:'uninitialized'})
  assert.throws(()=>m.result(),/still has queued jobs/)
  const settled=a.step(), terminal=m.step()
  assert.equal(terminal.job.kind,'settle')
  assert.deepEqual([start,resumed,settled],b.steps)
  assert.equal(settled.after.publishable,fulfilled)
  assert.deepEqual(settled.after.dependent,fulfilled?['number',v]:uninit)
  const observations=fulfilled?[1,sideValue,v,v,v]:[1,sideValue]
  assert.deepEqual(b.outcome.effects.map(x=>x[2]),observations)
  assert.deepEqual(a.result(),b.outcome)
  assert.deepEqual(m.result().trace.map(x=>x[1]),observations)
  assert.equal(fulfilled?b.outcome.result:b.outcome.rejection,v)
  assert.deepEqual(bytes,snapshot)
  const altered=readIntrinsicTlaProgramCut(bytes)
  const root=altered.program.modules.find(x=>x.url===core)
  const init=root.steps.find(x=>x[0]==='init')
  init.at(-1)[1]=side+':mark'
  const wrong=new TextEncoder().encode(JSON.stringify(altered))
  assert.throws(()=>createIntrinsicTlaProgramReference(wrong),/Invalid intrinsic TLA Program/)
  assert.throws(()=>inspectIntrinsicTlaProgramCutAdapter(wrong,{readIntrinsicTlaProgramCut}),/Invalid intrinsic TLA Program/)
}
console.log('4 held-out direct-ESM causal tapes, including initialized zero vs rejected zero; 8 wrong live-reference refusals')
