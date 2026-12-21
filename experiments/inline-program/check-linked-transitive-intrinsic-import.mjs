import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {cacheRelation} from './check-intrinsic-import-cache-source.mjs'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const id=name=>'./'+name+'.mjs',entry=id('entry'),target=id('target'),leaf=id('leaf'),relay=id('relay')
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const base=new URL('dynamic-esm-fixtures/intrinsic-import-dag/',dir)
const readFixture=name=>Object.fromEntries(['entry','left','right','target','relay','leaf','unused'].map(n=>[id(n),readFileSync(new URL(name+'/'+n+'.mjs',base),'utf8')]))
const modes=[
  [readFixture('success'),null],
  [readFixture('failure'),leaf],
  [readFixture('success'),relay]
]
modes[2][0][relay]=modes[2][0][relay].replace('Promise.resolve(10)','Promise.reject(42)')
const runs=[]
const drain=(envelope,port)=>{
  const stepper=createLinkedModuleStepper(envelope,port),prefix=[]
  for(let r;(r=stepper.step());)prefix.push(r)
  return {prefix,result:stepper.result(),snapshot:stepper.snapshot()}
}
for(const [source,origin] of modes){
  const subtree={[target]:source[target],[relay]:source[relay],[leaf]:source[leaf]}
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(source,entry,{dynamic:'intrinsic-dag-branches'}))
  const plain=drain(lowerLinkedModuleEnvelope(compileStaticGraph(subtree,target,{asyncDag:'intrinsic-dependency-dag'})))
  const wrapped=drain(envelope,port),signals=wrapped.prefix.flatMap(r=>r.signals)
  const cache=cacheRelation([target,target,target])
  assert.deepEqual(wrapped.prefix.filter(r=>r.job.kind==='import-start').map(r=>r.job.url),cache.evaluations)
  assert.deepEqual(signals.filter(s=>s.kind==='intrinsic-import-dag-step').map(s=>s.job),plain.prefix.map(r=>r.job))
  assert.deepEqual(wrapped.result.trace.filter(([name])=>name in subtree),plain.result.trace)
  const terminal=signals.find(s=>s.kind==='intrinsic-import-dag-settled')
  const names=new Set(plain.result.trace.map(([name])=>name))
  assert.deepEqual([...names],origin===leaf?[leaf]:origin===relay?[leaf,relay]:[leaf,relay,target])
  if(origin){
    assert.deepEqual([terminal.status,terminal.origin,terminal.value],['PromiseRejection',origin,42])
    assert.deepEqual(wrapped.snapshot.namespaces,[])
    assert.equal(wrapped.snapshot.cells.find(c=>c.id===target+':value').contents.kind,'uninitialized')
  }
  assert.equal(wrapped.snapshot.modules.find(m=>m.url===id('unused')).status,'unstarted')
  assert.equal(wrapped.result.output.value,9)
  assert.deepEqual(wrapped.result.trace.map(([,v])=>v).filter(v=>typeof v==='boolean'),[true,true,true])
  assert.throws(()=>createLinkedModuleStepper(envelope,{...port,fixtureReply:{module:leaf,fulfilled:true}}),/Invalid export read descriptor/)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(wrapped.prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,port).result,wrapped.result)
  runs.push({envelope,witness})
}
const [,a,b]=runs
assert.throws(()=>replayLinkedModulePrefix(b.envelope,{...b.witness,prefix:a.witness.prefix},port),/prefix mismatch/)
console.log('3 static/deferred subtree projections; distinct real failure owners for equal 42 and public 9; replay refused')
