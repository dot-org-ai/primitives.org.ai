import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {ownFrames} from './check-two-site-frame-certificate.mjs'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/class-array-multi-resume/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,describeLinkedModuleCapability,runLinkedModuleDispatch,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const ts=createRequire(new URL('typescript-tool-anchor.cjs',dir))('typescript')
assert.equal(ts.version,'5.9.3')
const entry='./entry.mjs', point=entry+':point'
const compile=code=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:code},entry,{ownedRecords:'class-array-owned-resume'}))
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const runs=[]
for(const [family,change] of [['success',false],['first-reject',false],['second-reject',false],['success',true]]){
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
  }else source=source.replace('Promise.resolve(12)','Promise.resolve(0)')
  const e=compile(source),d=describeLinkedModuleCapability(e)
  const [mod]=e.modules,sites=mod.steps.flatMap((s,i)=>s[0]==='promise-await'?[i]:[])
  const lex=[...source.matchAll(/await Promise\.(resolve|reject)\((\d+)\)/g)]
    .map(([,mode,value],i)=>({site:sites[i],ordinal:i+1,outcome:mode==='resolve',scalar:+value}))
  const initial=Number(/new Point\((\d+)\)/.exec(source)[1])
  const writes=[...source.matchAll(/point.raw = (\d+)/g)].map(([,x])=>+x)
  assert.deepEqual(d.ownedComposition.awaitSites,sites)
  const oracle=ownFrames(sites,initial,writes),parts=[oracle.initialFrame]
  for(const event of lex){
    const before=parts.at(-1)
    if(before.phase!=='queued')break
    parts.push(oracle.step(before,event))
  }
  const end=oracle.settle(parts.at(-1))
  const m=createLinkedModuleStepper(e,port),rows=[]
  for(let r;(r=m.step());){
    rows.push(r)
    if(r.after.intrinsicDependency.queue.length)assert.throws(()=>m.result(),/still has queued/)
  }
  const queue=part=>({module:entry,site:part.site,occurrence:part.ordinal})
  const suspends=rows.filter(r=>r.after.ownedSuspension)
  assert.deepEqual(suspends.map(r=>[r.after.ownedSuspension,r.after.modules[0].pc]),
    parts.filter(p=>p.phase==='queued').map(p=>[queue(p),p.pc]))
  assert.deepEqual(suspends.map(r=>r.after.intrinsicDependency.queue[0].scalar),lex.slice(0,suspends.length).map(x=>x.scalar))
  const result=m.result()
  const flat=rows.flatMap(r=>r.signals)
  const constructors=flat.filter(s=>s.kind==='owned-constructor-enter')
  assert.equal(constructors.length,1)
  assert.equal(flat.filter(s=>s.kind==='owned-array-allocation').length,1)
  assert.deepEqual(flat.filter(s=>s.kind==='owned-record-write').map(s=>s.value.value),end.writes)
  assert.deepEqual(flat.filter(s=>s.kind==='owned-call').map(s=>s.argument),
    end.argHistory.map(([v])=>[v,{kind:'undefined'}]))
  assert(flat.filter(s=>s.kind==='owned-member-reference').every(s=>s.receiver===constructors[0].receiver))
  for(const [i,part] of parts.entries()){
    const r=rows[i],raw=r.after.cells.find(c=>c.id===point).contents.fields.find(([k])=>k==='raw')[1].value
    assert.equal(raw,part.raw)
  }
  assert.equal(result.output?.value??null,end.published)
  assert.equal(result.rejection??null,end.rejection)
  assert.equal(rows.at(-1).after.cells.find(c=>c.id===entry+':latest').contents.kind,end.published===null?'uninitialized':'number')
  const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',fileURLToPath(new URL('native.mjs',base)),family],
    {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
  assert.deepEqual({trace:result.trace.map(([,v])=>v),reason:result.rejection,output:result.output?.value},
    {trace:native.trace.filter(v=>typeof v==='number'),reason:native.reason,output:native.output})
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(rows))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,port).result,result)
  if(suspends.length===2){
    const transplanted=structuredClone(witness)
    ;[transplanted.prefix[0],transplanted.prefix[1]]=[transplanted.prefix[1],transplanted.prefix[0]]
    assert.throws(()=>replayLinkedModulePrefix(e,transplanted,port),/mismatch/i)
  }
  runs.push({e,witness,result})
}
const [a,,,b]=runs
assert.deepEqual(a.result,b.result)
assert.throws(()=>replayLinkedModulePrefix(b.e,{...b.witness,prefix:a.witness.prefix},port),/mismatch/i)
console.log('4 linked two-site cases compared to separate PC oracle; distinct reject cuts and authentic alternate second payload')
