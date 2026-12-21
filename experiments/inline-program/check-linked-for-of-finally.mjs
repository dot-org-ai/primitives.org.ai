import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {completionAfterCleanup} from './check-loop-finally-await-source.mjs'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/array-for-of-finally/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,describeLinkedModuleCapability,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const ts=createRequire(new URL('typescript-tool-anchor.cjs',dir))('typescript')
assert.equal(ts.version,'5.9.3')
const entry='./entry.mjs'
const compile=code=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:code},entry,{ownedRecords:'array-for-of-resume'}))
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
function independentSource(code){
  const initial=/const rows = \[([^\]]+)/.exec(code)[1].split(',').map(Number)
  const [rejectItem,rejectReason,accepted]=[ /await \(item === (\d+)/,/Promise.reject\((\d+)\)/,/Promise.resolve\((\d+)\)/ ].map(p=>+p.exec(code)[1])
  const [protectedBody,cleanupBody]=code.split('    finally {')
  const match=(text,op)=>Number(new RegExp('if \\(item === (\\d+)\\)\\s+'+op+';').exec(text)?.[1])
  const breakWhen=match(protectedBody,'break'), cleanupBreak=match(cleanupBody,'break')
  const continueWhen=Number(/if \(item === (\d+)\) \{[^}]+continue;/.exec(protectedBody)?.[1])
  const writeWhen=Number(/if \(item === (\d+)\)[ \n{]+rows\[1\]/.exec(protectedBody)[1])
  const write=Number(/rows\[1\] = (\d+)/.exec(protectedBody)[1])
  const visits=[],trace=[],writes=[]
  let reason
  for(let i=0;i<initial.length;i++){
    const item=initial[i]
    trace.push(item)
    const reject=item===rejectItem
    if(!reject){trace.push(60);if(item===writeWhen){initial[1]=write;writes.push(write)}}
    const pending=reject?{kind:'throw',reason:rejectReason}:
      {kind:item===breakWhen?'break':item===continueWhen?'continue':'normal'}
    trace.push(70)
    const cleanup={kind:item===cleanupBreak?'break':'normal'}
    visits.push({i,item,scalar:reject?rejectReason:accepted,fulfilled:!reject,pending:pending.kind,cleanup:cleanup.kind})
    const completed=completionAfterCleanup(pending,cleanup)
    if(completed.kind==='throw'){reason=completed.reason;break}
    if(completed.kind==='break')break
  }
  const output=reason===undefined?initial[1]:undefined
  if(output!==undefined)trace.push(output)
  return {visits,trace,writes,reason,output}
}
const runs=[]
for(const [fixture,alternate] of [['success',false],['reject',false],['override',false],['continue',false],['success',true]]){
  let code=readFileSync(new URL(fixture+'/emitted/entry.mjs',base),'utf8')
  if(alternate)code=code.replace('Promise.resolve(11)','Promise.resolve(0)')
  else{
    const typed=fileURLToPath(new URL(fixture+'/typed/entry.mts',base))
    const program=ts.createProgram([typed],{strict:true,types:[],lib:['lib.es2022.d.ts'],libReplacement:false,
      target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
      verbatimModuleSyntax:true,erasableSyntaxOnly:true,isolatedModules:true,sourceMap:true,inlineSources:true,noEmitOnError:true})
    assert.deepEqual(ts.getPreEmitDiagnostics(program),[])
    const emitted=[]
    assert.equal(program.emit(undefined,(name,bytes)=>{if(name.endsWith('.mjs'))emitted.push(bytes)}).emitSkipped,false)
    assert.deepEqual(emitted,[code])
  }
  const expected=independentSource(code),e=compile(code),d=describeLinkedModuleCapability(e),m=createLinkedModuleStepper(e,port),steps=[]
  for(let step;(step=m.step());)steps.push(step)
  const {array,loopIndex,bodySite}=d.ownedComposition
  const paused=steps.filter(s=>s.after.ownedSuspension)
  assert.deepEqual(paused.map(s=>{
    const owner=s.after.ownedSuspension
    assert.deepEqual([owner.module,owner.site,owner.bodySite],[entry,loopIndex,bodySite])
    assert.equal(s.after.ownedLoop.pc,bodySite+1)
    return [s.after.ownedLoop.index,owner.occurrence,s.after.intrinsicDependency.queue[0].scalar]
  }),expected.visits.map(x=>[x.i+1,x.i+1,x.scalar]))
  const all=steps.flatMap(s=>s.signals)
  assert.deepEqual(all.filter(s=>s.kind==='owned-loop-finally').map(s=>[s.cell,s.index,s.pending,s.cleanup]),
    expected.visits.map(x=>[array,x.i,x.pending,x.cleanup]))
  assert.deepEqual(all.filter(s=>s.kind==='owned-record-write').map(s=>s.value.value),expected.writes)
  assert.deepEqual(all.filter(s=>s.kind==='owned-for-of-next').map(s=>[s.index,s.value.value]),expected.visits.map(x=>[x.i,x.item]))
  assert.equal(all.filter(s=>s.kind==='owned-array-allocation').length,1)
  const result=m.result()
  const actual={trace:result.trace.map(([,v])=>v),output:result.output?.value,reason:result.rejection}
  assert.deepEqual(actual,{trace:expected.trace,output:expected.output,reason:expected.reason})
  const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',fileURLToPath(new URL('native.mjs',base)),fixture],
    {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
  assert.deepEqual(actual,{trace:native.trace.filter(v=>typeof v==='number'),output:native.output,reason:native.reason})
  const unsupported=code.replace('observe(70);','await Promise.resolve(70);')
  assert.throws(()=>compile(unsupported),/Invalid bounded owned async/)
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(steps))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,port).result,result)
  runs.push({e,witness,result})
}
const [a,,,,b]=runs
assert.deepEqual(a.result,b.result)
assert.throws(()=>replayLinkedModulePrefix(b.e,{...b.witness,prefix:a.witness.prefix},port),/mismatch/i)
console.log('5 real synchronous-finally routes after protected await; exact typed Completion and cursor visit')
