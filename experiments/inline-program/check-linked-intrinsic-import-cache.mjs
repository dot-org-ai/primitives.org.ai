import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {cacheRelation} from './check-intrinsic-import-cache-source.mjs'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const id=name=>'./'+name+'.mjs'
const entry=id('entry'), target=id('target')
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const base=new URL('dynamic-esm-fixtures/intrinsic-branches/',dir)
const histories=[]
for(const name of ['success','failure','alternate']){
  const fixture=name==='alternate'?'success':name
  const source=Object.fromEntries(['entry','left','right','target','unused'].map(n=>[id(n),readFileSync(new URL(fixture+'/'+n+'.mjs',base),'utf8')]))
  if(name==='alternate')source[entry]=source[entry].replace('observe(7);','observe(6);')
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(source,entry,{dynamic:'intrinsic-branches'}))
  const work=createLinkedModuleStepper(envelope,port),prefix=[]
  for(let r;(r=work.step());)prefix.push(r)
  const signals=prefix.flatMap(r=>r.signals)
  const bindings=signals.filter(s=>s.kind==='import-result-bound')
  const modeled=cacheRelation([target,target,target])
  assert.deepEqual(prefix.filter(r=>r.job.kind==='import-start').map(r=>r.job.url),modeled.evaluations)
  assert.deepEqual(prefix.filter(r=>r.job.kind==='intrinsic-import-resume').map(r=>r.job.url),modeled.evaluations)
  assert.deepEqual(bindings.map(s=>s.module),[id('left'),id('right'),entry])
  assert(bindings.every(s=>s.target===target && s.outcome===(fixture==='success'?'ok':'SourceThrow')))
  const started=prefix.find(r=>r.job.kind==='import-start').after
  assert.equal(started.importerContinuations.filter(c=>c.state==='pending').length,2)
  assert.deepEqual(started.namespaces,[])
  assert.equal(started.cells.find(c=>c.id===target+':value').contents.kind,'uninitialized')
  assert.deepEqual(work.result().trace.map(([,v])=>v).filter(v=>typeof v==='boolean'),
    [modeled.equalResults[0][1],modeled.equalResults[0][2],modeled.equalResults[1][2]])
  assert.equal(work.result().output.value,9)
  if(fixture==='failure'){
    assert.deepEqual(work.snapshot().namespaces,[])
    assert.equal(work.snapshot().cells.find(c=>c.id===target+':value').contents.kind,'uninitialized')
  }
  assert.throws(()=>createLinkedModuleStepper(envelope,{...port,fixtureReply:{module:target,fulfilled:true}}),/Invalid export read descriptor/)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,port).result,work.result())
  histories.push({envelope,witness})
}
assert.throws(()=>replayLinkedModulePrefix(histories[2].envelope,{...histories[2].witness,prefix:histories[0].witness.prefix},port),/prefix mismatch/)
console.log('3 actual linked histories: one intrinsic evaluation, per-import continuation, cache identity, no external receipt')
