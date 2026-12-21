import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {classArrayValue} from './check-tla-class-array-source.mjs'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/class-array-owned-resume/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,describeLinkedModuleCapability,runLinkedModuleDispatch,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const ts=createRequire(new URL('typescript-tool-anchor.cjs',dir))('typescript')
assert.equal(ts.version,'5.9.3')
const entry='./entry.mjs', point=entry+':point'
const compile=code=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:code},entry,{ownedRecords:'class-array-owned-resume'}))
const port={exportRead:{module:entry,export:'withHole',type:'number',cell:entry+':withHole'}}
const runs=[]
for(const [family,change] of [['success',null],['success','different-await'],['success','same-argv'],['failure',null]]){
  let source=readFileSync(new URL(family+'/emitted/entry.mjs',base),'utf8')
  if(!change){
    const typed=fileURLToPath(new URL(family+'/typed/entry.mts',base))
    const program=ts.createProgram([typed],{strict:true,types:[],lib:['lib.es2022.d.ts'],libReplacement:false,
      target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
      verbatimModuleSyntax:true,erasableSyntaxOnly:true,isolatedModules:true,sourceMap:true,inlineSources:true,noEmitOnError:true})
    assert.deepEqual(ts.getPreEmitDiagnostics(program),[])
    const emit=[]
    assert.equal(program.emit(undefined,(file,bytes)=>{if(file.endsWith('.mjs'))emit.push(bytes)}).emitSkipped,false)
    assert.deepEqual(emit,[source])
  }
  if(change==='different-await')source=source.replace('Promise.resolve(1)','Promise.resolve(0)')
  if(change==='same-argv')source=source.replace('const hole = [,];','const hole = [undefined];')
  const e=compile(source),d=describeLinkedModuleCapability(e),[module]=e.modules
  const site=module.steps.findIndex(op=>op[0]==='promise-await')
  const fulfilled=source.includes('Promise.resolve')
  const payload=Number(/await Promise\.(?:resolve|reject)\((\d+)\)/.exec(source)[1])
  const constructorRaw=Number(/new Point\((\d+)\)/.exec(source)[1])
  const finalRaw=Number(/point.raw = (\d+)/.exec(source)[1])
  const tail=m=>classArrayValue(finalRaw,m).raw.map(x=>x===undefined?{kind:'undefined'}:x)
  assert.equal(d.ownedComposition.awaitSite,site)
  assert.deepEqual(d.ownedComposition,{module:entry,classes:1,instances:1,arrays:2,arraySlots:1,classCalls:2,
    spreadCalls:2,classArgumentReads:2,steps:module.steps.length,awaitSite:site,postAwaitWrites:1,postAwaitReads:2})
  const oversized=source.replace(/const hole = \[(?:,|undefined)\];/,'const hole = [,,];')
  assert.notEqual(oversized,source)
  assert.throws(()=>compile(oversized),/Invalid bounded owned/)
  const twoAwaits=source.replace(/(await Promise[^;]+;)/,'$1 await Promise.resolve(1);')
  assert.throws(()=>compile(twoAwaits),/Invalid bounded owned/)
  const fake={...d,ownedComposition:{...d.ownedComposition,postAwaitReads:1}}
  assert.throws(()=>runLinkedModuleDispatch({envelope:e,descriptor:fake},port),/descriptor mismatch/)
  const m=createLinkedModuleStepper(e,port),rows=[]
  for(let s;(s=m.step());)rows.push(s)
  assert.equal(rows.length,3)
  const [pre,resume,settled]=rows
  const c=(s,id)=>s.cells.find(cell=>cell.id===entry+':'+id).contents
  const pinned={module:entry,site,occurrence:1}
  assert.deepEqual(pre.after.ownedSuspension,pinned)
  assert.equal(pre.after.modules[0].pc,site+1)
  assert.deepEqual(pre.after.intrinsicDependency.queue,[{kind:'resume',url:entry,outcome:fulfilled,scalar:payload}])
  const construct=rows.flatMap(r=>r.signals).filter(s=>s.kind==='owned-constructor-enter')
  assert.equal(construct.length,1);assert(pre.signals.includes(construct[0]))
  assert.deepEqual(c(pre.after,'point').fields,[['raw',{kind:'number',value:constructorRaw}]])
  for(const id of ['empty','hole','omitted','withHole'])assert.equal(c(pre.after,id).kind,'uninitialized')
  assert.deepEqual(resume.signals.find(s=>s.kind==='resume-owned-module'),{kind:'resume-owned-module',...pinned,fulfilled})
  assert.equal(resume.after.ownedSuspension,undefined)
  assert.equal(resume.after.intrinsicDependency.queue[0].kind,'settle')
  assert.deepEqual(settled.after.intrinsicDependency.queue,[])
  const result=m.result()
  if(fulfilled){
    assert.equal(resume.after.modules[0].pc,module.steps.length)
    assert.deepEqual(c(resume.after,'point').fields,[['raw',{kind:'number',value:finalRaw}]])
    assert.deepEqual(resume.signals.filter(s=>s.kind==='owned-member-reference').map(s=>s.receiver),[construct[0].receiver])
    assert.deepEqual(resume.signals.filter(s=>s.kind==='owned-call').map(s=>s.argument),[tail(false),tail(true)])
    assert.equal(result.output.value,classArrayValue(finalRaw,true).total)
  }else{
    assert.equal(result.rejection,payload);assert.equal(result.rejectionOrigin,entry);assert.equal(result.output,undefined)
    assert.deepEqual(c(resume.after,'point'),c(pre.after,'point'))
    assert(!resume.signals.some(s=>['owned-record-write','owned-array-allocation','owned-call'].includes(s.kind)))
  }
  const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',fileURLToPath(new URL('native.mjs',base)),family],
    {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
  assert.deepEqual(result.trace.map(([,v])=>v),native.trace.filter(v=>typeof v==='number'))
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(rows))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,port).result,result)
  runs.push({e,witness,result})
}
const [a,b,c]=runs
for(const changed of [b,c]){
  assert.deepEqual(a.result,changed.result)
  assert.throws(()=>replayLinkedModulePrefix(changed.e,{...changed.witness,prefix:a.witness.prefix},port),/mismatch/i)
}
console.log('4 linked pre-await heap timelines; changed resume payload and same-argv sparse history both refuse transplanted replay')
