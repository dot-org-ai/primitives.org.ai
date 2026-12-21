import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {forOfSourceModel,checkVisitTape} from './check-array-for-of-intrinsic-model.mjs'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/array-for-of-resume/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,describeLinkedModuleCapability,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const ts=createRequire(new URL('typescript-tool-anchor.cjs',dir))('typescript')
assert.equal(ts.version,'5.9.3')
const entry='./entry.mjs'
const compile=code=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:code},entry,{ownedRecords:'array-for-of-resume'}))
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const runs=[]
for(const [fixture,alt] of [['success',false],['reject',false],['skip',false],['every',false],['success',true]]){
  let code=readFileSync(new URL(fixture+'/emitted/entry.mjs',base),'utf8')
  if(alt)code=code.replace('Promise.resolve(11)','Promise.resolve(0)')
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
  const e=compile(code),d=describeLinkedModuleCapability(e)
  const {loopIndex,bodySite,array}=d.ownedComposition
  const [initial,rejectItem,rejectReason,fulfilled,writeWhen,writeIndex,writeValue]=
    [/const rows = \[([^\]]+)/,/await \(item === (\d+)/,/Promise.reject\((\d+)\)/,
      /Promise.resolve\((\d+)\)/,/if \(item === (\d+)\)\s+rows/,
      /rows\[(\d+)\] =/,/rows\[1\] = (\d+)/].map((p,i)=>i===0?p.exec(code)[1].split(',').map(Number):Number(p.exec(code)[1]))
  const breaks=[...code.matchAll(/if \(item === (\d+)\)\s+break;/g)].map(m=>({item:+m[1],pre:m.index<code.indexOf('await')}))
  const want=forOfSourceModel({initial,awaitSite:loopIndex,rejectItem,rejectReason,fulfilled,writeWhen,writeIndex,writeValue,
    preBreak:breaks.find(x=>x.pre)?.item,postBreak:breaks.find(x=>!x.pre)?.item})
  const m=createLinkedModuleStepper(e,port),rows=[]
  for(let r;(r=m.step());)rows.push(r)
  const waits=rows.filter(r=>r.after.ownedSuspension)
  const eventOwner=r=>r.after.ownedSuspension
  for(const r of waits){
    assert.equal(eventOwner(r).bodySite,bodySite)
    assert.equal(eventOwner(r).module,entry)
    assert.equal(r.after.ownedLoop.pc,bodySite+1)
    assert.equal(r.after.ownedLoop.array,array)
  }
  checkVisitTape(want,waits.map(r=>({site:eventOwner(r).site,occurrence:eventOwner(r).occurrence,index:r.after.ownedLoop.index,
    fulfilled:r.after.intrinsicDependency.queue[0].outcome,scalar:r.after.intrinsicDependency.queue[0].scalar})))
  const all=rows.flatMap(r=>r.signals),result=m.result()
  assert.equal(all.filter(s=>s.kind==='owned-array-allocation').length,1)
  assert.deepEqual(all.filter(s=>s.kind==='owned-for-of-next').map(s=>[s.cell,s.index,s.value.value]),
    want.read.map(x=>[array,x.index,x.value]))
  assert.deepEqual(all.filter(s=>s.kind==='owned-record-write').map(s=>[s.key,s.value.value]),want.writes)
  assert.equal(all.find(s=>s.kind==='owned-for-of-complete')?.result??null,want.completed)
  assert.deepEqual(result.trace.map(([,v])=>v),want.trace)
  assert.equal(result.output?.value,want.output);assert.equal(result.rejection,want.reason)
  const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',fileURLToPath(new URL('native.mjs',base)),fixture],
    {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
  assert.deepEqual({trace:want.trace,output:want.output,reason:want.reason},
    {trace:native.trace.filter(v=>typeof v==='number'),output:native.output,reason:native.reason})
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(rows))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,port).result,result)
  if(waits.length>1){
    const wrong=structuredClone(witness)
    ;[wrong.prefix[0],wrong.prefix[1]]=[wrong.prefix[1],wrong.prefix[0]]
    assert.throws(()=>replayLinkedModulePrefix(e,wrong,port),/mismatch/i)
  }
  runs.push({e,witness,result})
}
const [a,,,,b]=runs
assert.deepEqual(a.result,b.result)
assert.throws(()=>replayLinkedModulePrefix(b.e,{...b.witness,prefix:a.witness.prefix},port),/mismatch/i)
console.log('5 linked ordinary for-of paths match bounded source model, including truly unvisited await and stale occurrence prefix')
