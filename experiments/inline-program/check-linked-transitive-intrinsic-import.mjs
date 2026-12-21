import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {cacheRelation} from './check-intrinsic-import-cache-source.mjs'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const id=name=>'./'+name+'.mjs',entry=id('entry'),target=id('target'),leaf=id('leaf'),relay=id('relay')
const checkNormalized=process.argv.includes('--normalized')
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const base=new URL('dynamic-esm-fixtures/intrinsic-import-dag/',dir)
const readFixture=name=>Object.fromEntries(['entry','left','right','target','relay','leaf','unused'].map(n=>[id(n),readFileSync(new URL(name+'/'+n+'.mjs',base),'utf8')]))
const modes=[
  [readFixture('success'),null],
  [readFixture('failure'),leaf],
  [readFixture('success'),relay]
]
modes[2][0][relay]=modes[2][0][relay].replace('Promise.resolve(10)','Promise.reject(42)')
function checkNative(source,actual){
  const root=mkdtempSync(join(tmpdir(),'authored-deferred-dag-'))
  try{
    mkdirSync(join(root,'success'))
    // Copy only the fixed seven admitted fixture files and the closed native
    // runner. The only independent text change is Promise.reject(42) above.
    for(const [name,text] of Object.entries(source))writeFileSync(join(root,'success',name),text)
    writeFileSync(join(root,'native.mjs'),readFileSync(new URL('native.mjs',base)))
    const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',join(root,'native.mjs')],
      {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
    assert.deepEqual({trace:actual.trace.map(([,v])=>v),latest:actual.output.value},native)
  }finally{rmSync(root,{recursive:true,force:true})}
}
const runs=[]
const drain=(envelope,port)=>{
  const stepper=createLinkedModuleStepper(envelope,port),prefix=[], snapshots=[]
  let prior=stepper.snapshot()
  for(let r;(r=stepper.step());){
    prefix.push(r)
    const next=stepper.snapshot()
    snapshots.push([prior,next])
    prior=next
  }
  return {prefix,snapshots,result:stepper.result(),snapshot:stepper.snapshot()}
}
for(const [source,origin] of modes){
  const subtree={[target]:source[target],[relay]:source[relay],[leaf]:source[leaf]}
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(source,entry,{dynamic:'intrinsic-dag-branches'}))
  const plain=drain(lowerLinkedModuleEnvelope(compileStaticGraph(subtree,target,{asyncDag:'intrinsic-dependency-dag'})))
  const wrapped=drain(envelope,port),signals=wrapped.prefix.flatMap(r=>r.signals)
  checkNative(source,wrapped.result)
  const cache=cacheRelation([target,target,target])
  assert.deepEqual(wrapped.prefix.filter(r=>r.job.kind==='import-start').map(r=>r.job.url),cache.evaluations)
  assert.deepEqual(signals.filter(s=>s.kind==='intrinsic-import-dag-step').map(s=>s.job),plain.prefix.map(r=>r.job))
  assert.deepEqual(wrapped.result.trace.filter(([name])=>name in subtree),plain.result.trace)
  if(checkNormalized){
    // Compare runner-emitted facts, not the normalizer or its private state.
    // Ignore only wrapper signals/records external to the subtree.
    const projectCells=view=>view.cells.filter(c=>Object.keys(subtree).some(id=>c.id.startsWith(id+':')))
      .map(c=>[c.id,c.contents]).sort(([a],[b])=>a.localeCompare(b))
    const project=(row,job,transitions,[before,after])=>({job,transitions,
      effects:row.signals.filter(s=>s.module in subtree&&['observe','init','write'].includes(s.kind)),
      before:projectCells(before),after:projectCells(after)})
    const standalone=plain.prefix.map((row,i)=>project(row,row.job,row.transitions,plain.snapshots[i]))
    const deferred=wrapped.prefix.flatMap((row,i)=>row.signals.filter(s=>s.kind==='intrinsic-import-dag-step')
      .map(signal=>project(row,signal.job,signal.transitions,wrapped.snapshots[i])))
    assert.deepEqual(deferred,standalone)
    assert(standalone.some(row=>row.effects.length>0))
    const changed=structuredClone(deferred)
    const event=changed.find(r=>r.effects.length).effects[0]
    event.module=event.module===leaf?relay:leaf
    assert.notDeepEqual(changed,standalone) // same computed public result, wrong model effect owner
  }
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
console.log('3 static/deferred subtree projections; distinct real failure owners for equal 42 and public 9; replay refused'+
  (checkNormalized?'; compared step effects, transitions and pre/post cells':''))
