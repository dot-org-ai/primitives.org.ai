import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {createRequire} from 'node:module'
import {resolve,join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {completionAfterCleanup} from './check-loop-finally-await-source.mjs'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/array-for-of-double-finally/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,describeLinkedModuleCapability,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const ts=createRequire(new URL('typescript-tool-anchor.cjs',dir))('typescript')
assert.equal(ts.version,'5.9.3')
const entry='./entry.mjs'
const compile=code=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:code},entry,{ownedRecords:'array-for-of-resume'}))
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
function expectedSource(code){
  const data=/const rows = \[([^\]]+)/.exec(code)[1].split(',').map(Number)
  const spec=[...code.matchAll(/await \(item === (\d+) \? Promise.reject\((\d+)\) : Promise.resolve\((\d+)\)\)/g)].map(m=>m.slice(1).map(Number))
  assert.equal(spec.length,3)
  const phases=[],trace=[],cleanups=[],reads=[]
  function observeAwait(item,index,region,branch,pending){
    const [rejectWhen,reject,fulfill]=branch
    const outcome=item!==rejectWhen, scalar=outcome?fulfill:reject
    phases.push({index:index+1,region,phase:region==='body'?'body':'cleanup',occurrence:phases.length+1,outcome,scalar,pending})
    return outcome?{kind:'normal'}:{kind:'throw',reason:scalar,origin:phases.at(-1)}
  }
  let failure
  for(let i=0;i<data.length;i++){
    const item=data[i]
    reads.push([i,item]);trace.push(item)
    let pending=observeAwait(item,i,'body',spec[0])
    if(pending.kind==='normal'){
      trace.push(60)
      if(item===5){data[1]=9;pending={kind:'continue'}}
      if(item===9)pending={kind:'break'}
    }
    trace.push(69)
    const inner=observeAwait(item,i,'inner-cleanup',spec[1],pending)
    if(inner.kind==='normal')trace.push(73)
    cleanups.push([i,'inner-cleanup',pending.kind,inner.kind])
    pending=completionAfterCleanup(pending,inner)
    trace.push(70)
    const cleanup=observeAwait(item,i,'outer-cleanup',spec[2],pending)
    if(cleanup.kind==='normal')trace.push(71)
    cleanups.push([i,'outer-cleanup',pending.kind,cleanup.kind])
    const completed=completionAfterCleanup(pending,cleanup)
    if(completed.kind==='throw'){failure=completed;break}
    if(completed.kind==='break')break
  }
  const output=failure?undefined:data[1]
  if(output!==undefined)trace.push(output)
  return {phases,trace,cleanups,reads,failure,output}
}
function heldOutNative(source){
  const scratch=mkdtempSync(join(tmpdir(),'owned-await-finally-proof-'))
  try{
    writeFileSync(join(scratch,'entry.mjs'),source)
    writeFileSync(join(scratch,'main.mjs'),"const trace=[];globalThis.observe=x=>trace.push(x);let output,reason;try{const s=await import('./entry.mjs');output=s.latest}catch(e){reason=e};console.log(JSON.stringify({trace,output,reason}));")
    return JSON.parse(execFileSync('node',['--max-old-space-size=32',join(scratch,'main.mjs')],
      {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
  }finally{rmSync(scratch,{recursive:true,force:true})}
}
const runs=[]
for(const [fixture,change] of [['success',null],['body-reject',null],['inner-reject',null],['both-cleanup-reject',null],
  ['both-cleanup-reject','equal42'],['success','unused-zero']]){
  let code=readFileSync(new URL(fixture+'/emitted/entry.mjs',base),'utf8')
  if(change==='equal42')code=code.replace('Promise.reject(99)','Promise.reject(42)')
  if(change==='unused-zero')code=code.replace('Promise.resolve(22)','Promise.resolve(0)')
  if(!change){
    const typed=fileURLToPath(new URL(fixture+'/typed/entry.mts',base))
    const program=ts.createProgram([typed],{strict:true,types:[],lib:['lib.es2022.d.ts'],libReplacement:false,
      target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
      verbatimModuleSyntax:true,erasableSyntaxOnly:true,isolatedModules:true,sourceMap:true,inlineSources:true,noEmitOnError:true})
    assert.deepEqual(ts.getPreEmitDiagnostics(program),[])
    const emitted=[]
    assert.equal(program.emit(undefined,(name,bytes)=>{if(name.endsWith('.mjs'))emitted.push(bytes)}).emitSkipped,false)
    assert.deepEqual(emitted,[code])
  }
  const want=expectedSource(code),e=compile(code),d=describeLinkedModuleCapability(e),m=createLinkedModuleStepper(e,port),steps=[]
  for(let step;(step=m.step());)steps.push(step)
  const shape=d.ownedComposition
  assert.equal(shape.bodySite,shape.cleanupSite)
  assert.equal(d.awaits,3)
  assert.equal(shape.innerCleanupSite,shape.bodySite)
  assert.equal(shape.reactionLimit,shape.arrayLength*3)
  assert.equal(shape.cleanupDepth,2)
  const prior=steps.filter(s=>s.after.ownedSuspension)
  assert.deepEqual(prior.map(r=>{
    const {phase,occurrence,site,bodySite,module,region}=r.after.ownedSuspension
    assert.equal(phase,region==='body'?'body':'cleanup')
    assert.deepEqual([module,site,bodySite],[entry,shape.loopIndex,shape.bodySite])
    return {phase,region,occurrence,index:r.after.ownedLoop.index,pending:r.after.ownedLoop.cleanup?.pending.kind,pendingValue:r.after.ownedLoop.cleanup?.pending.value,
      scalar:r.after.intrinsicDependency.queue[0].scalar}
  }),want.phases.map(p=>({phase:p.phase,region:p.region,occurrence:p.occurrence,index:p.index,pending:p.pending?.kind,pendingValue:p.pending?.reason,scalar:p.scalar})))
  for(const [i,row] of prior.entries()){
    if(want.phases[i].phase==='cleanup')assert(!row.signals.some(s=>s.kind==='owned-for-of-next'))
    assert.equal(row.after.cells.find(c=>c.id===entry+':latest').contents.kind,'uninitialized')
  }
  const all=steps.flatMap(s=>s.signals),result=m.result()
  assert.deepEqual(all.filter(s=>s.kind==='owned-for-of-next').map(s=>[s.index,s.value.value]),want.reads)
  assert.deepEqual(all.filter(s=>s.kind==='owned-loop-finally').map(s=>[s.index,s.region,s.pending,s.cleanup]),want.cleanups)
  const propagated=all.find(s=>s.kind==='owned-loop-propagate-rejection')
  if(want.failure){
    const {origin,reason}=want.failure
    assert.deepEqual(propagated.origin,{pc:shape.loopIndex,phase:origin.phase,occurrence:origin.occurrence,bodySite:shape.bodySite,region:origin.region})
    assert.equal(propagated.value,reason)
  }else assert.equal(propagated,undefined)
  const native=change?heldOutNative(code):JSON.parse(execFileSync('node',['--max-old-space-size=32',fileURLToPath(new URL('native.mjs',base)),fixture],
    {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
  const observed={trace:result.trace.map(([,v])=>v),reason:result.rejection,output:result.output?.value}
  assert.deepEqual(observed,{trace:want.trace,reason:want.failure?.reason,output:want.output})
  assert.deepEqual(observed,{trace:native.trace.filter(v=>typeof v==='number'),reason:native.reason,output:native.output})
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(steps))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,port).result,result)
  const forged=structuredClone(witness), outer=forged.prefix.find(r=>r.after.ownedSuspension?.region==='outer-cleanup')
  outer.after.ownedSuspension.region='inner-cleanup'
  assert.throws(()=>replayLinkedModulePrefix(e,forged,port),/mismatch/i)
  outer.after.ownedSuspension.region='outer-cleanup'
  outer.after.ownedSuspension.occurrence--
  assert.throws(()=>replayLinkedModulePrefix(e,forged,port),/mismatch/i)
  runs.push({e,witness,result})
}
const [a,body,,,same,zero]=runs
assert.equal(body.result.rejection,same.result.rejection)
assert.notDeepEqual(body.result.trace,same.result.trace)
assert.deepEqual(a.result,zero.result)
for(const [old,next] of [[a,zero],[body,same]])
  assert.throws(()=>replayLinkedModulePrefix(next.e,{...next.witness,prefix:old.witness.prefix},port),/mismatch/i)
console.log('6 actual nested-region/native witnesses: both awaited, qualified region and pending 42→77→99')
