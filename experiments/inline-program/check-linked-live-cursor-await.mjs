import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {cursorStep} from './check-live-cursor-await-source.mjs'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/array-cursor-resume/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,describeLinkedModuleCapability,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const ts=createRequire(new URL('typescript-tool-anchor.cjs',dir))('typescript')
assert.equal(ts.version,'5.9.3')
const entry='./entry.mjs'
const compile=code=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:code},entry,{ownedRecords:'array-cursor-resume'}))
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const runs=[]
const array=entry+':rows', cursorCell=entry+':it'
for(const [fixture,alt] of [['success',false],['zero',false],['failure',false],['success',true]]){
  let source=readFileSync(new URL(fixture+'/emitted/entry.mjs',base),'utf8')
  if(alt)source=source.replace('Promise.resolve(11)','Promise.resolve(0)')
  else{
    const typed=fileURLToPath(new URL(fixture+'/typed/entry.mts',base))
    const program=ts.createProgram([typed],{strict:true,types:[],lib:['lib.es2022.d.ts'],libReplacement:false,
      target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
      verbatimModuleSyntax:true,erasableSyntaxOnly:true,isolatedModules:true,sourceMap:true,inlineSources:true,noEmitOnError:true})
    assert.deepEqual(ts.getPreEmitDiagnostics(program),[])
    const emit=[]
    assert.equal(program.emit(undefined,(file,bytes)=>{if(file.endsWith('.mjs'))emit.push(bytes)}).emitSkipped,false)
    assert.deepEqual(emit,[source])
  }
  const first=Number(/const rows = \[(\d+)\]/.exec(source)[1])
  const second=Number(/rows\[1\] = (\d+)/.exec(source)[1])
  const failed=source.includes('Promise.reject(')
  const awaited=Number(/await Promise\.(?:resolve|reject)\((\d+)\)/.exec(source)[1])
  const heap=new Map([[array,{length:1,slots:{0:first}}]])
  const a=cursorStep({owner:entry,target:array,index:0,ordinal:1,done:false},heap,entry,1)
  assert.equal(a.cursor.index,1);assert.equal(a.event.value,first)
  if(!failed)heap.get(array).slots[1]=second,heap.get(array).length=2
  const b=failed?a:cursorStep(a.cursor,heap,entry,1)
  const e=compile(source), d=describeLinkedModuleCapability(e), [module]=e.modules
  const site=module.steps.findIndex(op=>op[0]==='promise-await')
  assert.deepEqual(d.ownedComposition.awaitSites,[site])
  const m=createLinkedModuleStepper(e,port),steps=[]
  for(let r;(r=m.step());)steps.push(r)
  const [start,resume,last]=steps
  assert.equal(steps.length,3)
  assert.deepEqual(start.after.ownedSuspension,{module:entry,site,occurrence:1})
  const summarize=x=>[{cell:cursorCell,array,index:x.cursor.index}]
  assert.deepEqual(start.after.ownedCursors,summarize(a))
  assert.deepEqual(resume.after.ownedCursors,summarize(b))
  function fields(state){
    const cell=state.cells.find(c=>c.id===array).contents
    return Object.fromEntries(cell.fields.map(([key,d])=>[key,d.value]))
  }
  assert.deepEqual(fields(start.after),{length:1,0:first})
  assert.deepEqual(fields(resume.after),failed?{length:1,0:first}:{length:2,0:first,1:second})
  assert.equal(start.after.intrinsicDependency.queue[0].scalar,awaited)
  const all=steps.flatMap(r=>r.signals)
  assert.deepEqual(all.filter(s=>s.kind==='owned-array-allocation').map(s=>[s.cell,s.length]),[[array,1]])
  assert.deepEqual(all.filter(s=>s.kind==='owned-cursor-next').map(s=>[s.cell,s.array,s.index,s.value.value]),
    (failed?[a]:[a,b]).map(x=>[cursorCell,array,x.cursor.index-1,x.event.value]))
  assert.equal(last.after.intrinsicDependency.queue.length,0)
  const actual=m.result()
  if(failed){
    assert.equal(actual.rejection,awaited);assert.equal(actual.output,undefined)
    assert.equal(last.after.cells.find(c=>c.id===entry+':latest').contents.kind,'uninitialized')
  }else assert.equal(actual.output.value,b.event.value)
  const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',fileURLToPath(new URL('native.mjs',base)),fixture],
    {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
  assert.deepEqual({trace:actual.trace.map(([,v])=>v),output:actual.output?.value,reason:actual.rejection},
    {trace:native.trace.filter(v=>typeof v==='number'),output:native.output,reason:native.reason})
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(steps))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,port).result,actual)
  const corrupt=structuredClone(witness);corrupt.prefix[0].after.ownedCursors[0].index=2
  assert.throws(()=>replayLinkedModulePrefix(e,corrupt,port),/mismatch/i)
  runs.push({e,witness,actual})
}
const [a,,,b]=runs
assert.deepEqual(a.actual,b.actual)
assert.throws(()=>replayLinkedModulePrefix(b.e,{...b.witness,prefix:a.witness.prefix},port),/mismatch/i)
console.log('4 actual retained cursor projections: dynamic extension and same owner/index, reject stays at index 1')
