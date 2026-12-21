import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {statefulSourceRelation} from './check-stateful-program-refinement-source.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const load=n=>import(new URL(n,dir))
const {compileStaticGraph}=await load('static-esm-graph.mjs')
const {lowerLinkedModuleEnvelope,createLinkedModuleStepper}=await load('linked-module-envelope.mjs')
const {inspectOwnedResumeProgramCutAdapter}=await load('owned-resume-program-cut-adapter.mjs')
const {createOwnedResumeProgramReference,encodeOwnedResumeProgramCut,readOwnedResumeProgramCut}=await import(
  pathToFileURL(resolve(process.env.ORDINARY_PROGRAM_CUT_ROOT,'owned-resume-program-cut.mjs')))
const entry='./entry.mjs', id=name=>entry+':'+name
const port={exportRead:{module:entry,export:'withHole',cell:id('withHole'),type:'number'}}
const cases=[]
for(const [seed,value,fulfilled] of [[0,3,true],[0,3,false],[3,7,true],[3,7,false],[7,0,true]]){
  const raw=readFileSync(new URL('owned-resume-program-fixtures/'+(fulfilled?'success':'failure')+'/emitted/entry.mjs',dir),'utf8')
  const yamlFreeSource=raw.replace('new Point(7)','new Point('+seed+')').replace('point.raw = 0','point.raw = '+value)
  const expected=statefulSourceRelation({seed,value,fulfilled})
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:yamlFreeSource},entry,{ownedRecords:'class-array-owned-resume'}))
  const bytes=encodeOwnedResumeProgramCut(envelope), copy=bytes.slice()
  const ref=createOwnedResumeProgramReference(bytes)
  const linked=inspectOwnedResumeProgramCutAdapter(bytes,{readOwnedResumeProgramCut:x=>{assert.equal(x,bytes);return readOwnedResumeProgramCut(x)}})
  const m=createLinkedModuleStepper(envelope,port)
  const [pause,resume,settle]=[ref.step(),ref.step(),ref.step()]
  const physical=[m.step(),m.step(),m.step()]
  assert.deepEqual(physical.map(r=>r.signals.find(x=>x.kind==='intrinsic-dependency-step').job.kind),['start','resume','settle'])
  assert.deepEqual([pause,resume,settle],linked.steps)
  assert.deepEqual(ref.result(),linked.outcome)
  assert.equal(pause.after.suspended[1],6)
  assert.equal(pause.after.suspended[2],expected.parked.key.occurrence)
  assert.equal(pause.after.receiverField,expected.parked.heap[0][1])
  assert.deepEqual(pause.after.arrays,[[id('empty'),0],[id('hole'),1]])
  assert.deepEqual(resume.after.arrays,pause.after.arrays)
  assert.equal(resume.after.receiverField,expected.chosen.heap[0][1])
  assert.deepEqual([pause.after.publishable,resume.after.publishable,settle.after.publishable],[false,false,fulfilled])
  const token=pause.events.find(x=>x[0]==='receiver-allocate')[2]
  assert.equal(pause.events.filter(x=>x[0]==='receiver-allocate').length,1)
  const heapEvents=resume.events.filter(x=>['member-reference','receiver-write'].includes(x[0]))
  assert.deepEqual(heapEvents.map(x=>x[2]),fulfilled?[token,token]:[])
  assert(!resume.events.some(x=>x[0]==='receiver-allocate'))
  assert.deepEqual(resume.events.filter(x=>x[0]==='call').map(x=>[x[2],x[3]]),fulfilled?[
    [[value],expected.chosen.ports.omitted],[[value,{kind:'undefined'}],expected.chosen.ports.withHole],
  ]:[])
  assert.deepEqual(linked.outcome.effects.map(x=>x[2]),expected.chosen.observations)
  assert.equal(fulfilled?linked.outcome.result:linked.outcome.rejection,fulfilled?expected.chosen.ports.withHole:42)
  assert.deepEqual(bytes,copy)
  cases.push(linked.outcome)
}
assert.notDeepEqual(cases[0],cases[1])
console.log('5 exact stateful byte/heap comparisons; preserved arrays, fresh spread vectors, linked PC and publication boundary')
