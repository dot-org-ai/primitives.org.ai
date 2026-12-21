import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const directory=d=>pathToFileURL(resolve(d,'experiments/durable-follow-up')+'/')
const mod=directory(process.argv[2]), typed=directory(process.argv[3])
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',mod))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',mod))
const {emitTypeScriptModuleArtifact,explicitEmitProfile}=await import(new URL('portable-ts.mjs',typed))
const files=new URL('lexical-callable-fixtures/owned-record/',mod)
const [entry,state]=['./entry.mjs','./state.mjs']
const read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const load=(mode,ext='mjs')=>Object.fromEntries(['entry','state'].map(n=>['./'+n+'.'+ext,readFileSync(new URL(mode+'/'+n+'.'+ext,files),'utf8')]))
const compile=s=>lowerLinkedModuleEnvelope(compileStaticGraph(s,entry,{ownedRecords:true}))
// Finite independent authored source-tape semantics: explicit private object identity
// ensures allocation only once, mutation before reverse write, scalar reads only.
function relation(initial,operations) {
  let cell=initial, heap, output
  const trace=[],writes=[]
  const run=(op)=>{
    const [tag,a,b]=op
    if(tag==='alloc') {
      assert.equal(heap,undefined)
      heap=new Map(); cell=heap
    } else if(tag==='set') {
      assert.equal(cell,heap)
      const key=Array.isArray(a)?run(a):a
      heap.set(String(key),b); writes.push([String(key),b]); return b
    } else if(tag==='get') {
      assert.equal(cell,heap)
      return heap.get(String(a))
    } else if(tag==='observe') trace.push(Array.isArray(a)?run(a):a)
    else if(tag==='export') {
      output=run(a); assert(typeof output==='number'||typeof output==='string')
    } else throw Error('bad tape')
  }
  operations.forEach(run)
  return {trace,writes,output}
}
function compare(sources,name,initial,ops) {
  const expected=relation(initial,ops)
  const env=compile(sources), m=createLinkedModuleStepper(env,read)
  assert.equal(m.snapshot().cells.find(c=>c.id===state+':'+name).contents.kind,initial===undefined?'undefined':'uninitialized')
  const tape=[]
  for(let r;(r=m.step());) tape.push(r)
  const actual=m.result()
  assert.deepEqual(actual.trace.map(x=>x[1]),expected.trace)
  assert.equal(actual.output.value,expected.output)
  assert.deepEqual(tape.flatMap(r=>r.signals.filter(s=>s.kind==='owned-record-write').map(s=>[s.key,s.value.value])),expected.writes)
  assert.throws(()=>createLinkedModuleStepper(env,{exportRead:{module:state,export:name,type:'number',cell:state+':'+name}}))
  assert.deepEqual(replayLinkedModulePrefix(env,{format:linkedReplayWitnessFormat,envelope:env,prefix:JSON.parse(JSON.stringify(tape))},read).result,actual)
  return expected
}
const raw=load('handwritten')
const row=['set','row',2], spare=['set',2,'spare']
const suffix=[['observe',['get','row']],['set','row',7],['observe',['get',2]],['observe',['get','row']],['export',['get','row']]]
const a=compare(raw,'rack','TDZ',[['alloc'],row,spare,...suffix])
const reversed={...raw,[state]:raw[state].replace('stock["row"] = 2\n  stock[2] = "spare"','stock[2] = "spare"\n  stock["row"] = 2')}
const b=compare(reversed,'rack','TDZ',[['alloc'],spare,row,...suffix])
assert.deepEqual([a.output,a.trace],[b.output,b.trace])
assert.notDeepEqual(a.writes,b.writes)
const original=load('typed','mts'), emit=s=>emitTypeScriptModuleArtifact(s,{emitProfile:explicitEmitProfile}).moduleArtifact.javascript
assert.throws(()=>emitTypeScriptModuleArtifact(original),e=>e.phase==='typecheck'&&e.codes.includes(1294))
const base=emit(original)
assert.deepEqual(base,load('emitted'))
const varied={...original,'./state.mts':original['./state.mts'].replace('Base = 7, Ready','Base = 31, Ready, Frozen'),
  './entry.mts':original['./entry.mts'].replace('Tier.Ready','Tier.Frozen').replace('Tier[8]','Tier[33]')}
for(const [s,v,names] of [[base,7,['Base','Ready']],[emit(varied),31,['Base','Ready','Frozen']]]) {
  const value=v+names.length-1
  compare(s,'Tier',undefined,[['alloc'],...names.map((n,i)=>['set',['set',n,v+i],n]),
    ['observe',3],['observe',['get',names.at(-1)]],['observe',['get',value]],['observe',9],['export',['get',names.at(-1)]]])
}
const unsupported=emit({...original,'./state.mts':original['./state.mts'].replace('Base = 7, Ready','Base = 7, Ready = Number("8")')})
assert.throws(()=>compile(unsupported),/scoped to the lexical argument/)
console.log('4 exact scalar/journal/provenance projections plus 2 phase negatives; same output, different valid write order')
