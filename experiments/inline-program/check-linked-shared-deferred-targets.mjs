import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const id=n=>'./'+n+'.mjs', entry=id('entry'), leaf=id('leaf')
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const base=new URL('dynamic-esm-fixtures/shared-intrinsic-import-dag/',dir)
const histories=[]
for(const [fixture,late] of [['success','target'],['success','other'],['failure','target'],['failure','other']]){
  const source=Object.fromEntries(['entry','left','right','target','other','relay','leaf','unused'].map(n=>[id(n),readFileSync(new URL(fixture+'/'+n+'.mjs',base),'utf8')]))
  source[entry]=source[entry].replace("import('./target.mjs')","import('./"+late+".mjs')")
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(source,entry,{dynamic:'shared-intrinsic-dag'}))
  const stepper=createLinkedModuleStepper(envelope,port),prefix=[]
  for(let row;(row=stepper.step());)prefix.push(row)
  const signals=prefix.flatMap(row=>row.signals), outcomes=signals.filter(s=>s.kind==='import-result-bound')
  const projectedIdentity=(a,b)=>fixture==='failure'||a===b
  assert.deepEqual([outcomes[0].target,outcomes[1].target,outcomes[2].target],['target','other',late].map(id))
  const result=stepper.result()
  assert.deepEqual(result.trace.map(([,v])=>v).filter(v=>typeof v==='boolean'),
    [projectedIdentity('target','other'),projectedIdentity('target',late),projectedIdentity('other',late)])
  assert.equal(result.output.value,9)
  const starts=prefix.filter(r=>r.job.kind==='import-start')
  assert.deepEqual(starts.map(r=>r.job.url),[id('target'),id('other')])
  assert.equal(starts[1].after.modules.find(m=>m.url===leaf).status,'intrinsic-import-await')
  assert.equal(result.trace.filter(([url])=>url===leaf).length,1)
  assert.equal(stepper.snapshot().modules.find(m=>m.url===id('unused')).status,'unstarted')
  const settled=signals.filter(s=>s.kind==='intrinsic-import-dag-settled')
  assert.equal(settled.length,2)
  if(fixture==='failure'){
    assert.deepEqual(settled.map(s=>[s.origin,s.value]),[[leaf,42],[leaf,42]])
    assert.deepEqual(stepper.snapshot().namespaces,[])
    assert(!result.trace.some(([url])=>[id('target'),id('other'),id('relay')].includes(url)))
  }
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,port).result,result)
  histories.push({envelope,witness,result})
}
for(const [a,b] of [[0,1],[2,3]]){
  const [before,after]=[histories[a],histories[b]]
  assert.throws(()=>replayLinkedModulePrefix(after.envelope,{...after.witness,prefix:before.witness.prefix},port),/prefix mismatch/)
}
assert.deepEqual(histories[2].result,histories[3].result)
console.log('4 linked cache variants: genuine late-target changes reject swapped history even when failure outcome is byte-identical')
