import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {classArrayValue,checkTlaClassCertificate,generateTlaClassTape} from './check-tla-class-array-source.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/class-array-imported-constructor/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,describeLinkedModuleCapability,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const ts=createRequire(new URL('typescript-tool-anchor.cjs',dir))('typescript')
assert.equal(ts.version,'5.9.3')
const entry='./entry.mjs',state='./state.mjs',binding=state+':ready', raw=v=>v===undefined?{kind:'undefined'}:v
const compile=source=>lowerLinkedModuleEnvelope(compileStaticGraph(source,entry,{ownedRecords:'class-array-imported-constructor'}))
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const histories=[]
for(const [name,alt] of [['seven',false],['zero',false],['failure',false],['zero',true]]){
  const source=Object.fromEntries([entry,state].map(id=>[id,readFileSync(new URL(name+'/emitted/'+id.slice(2),base),'utf8')]))
  if(!alt){
    const typed=[entry,state].map(id=>fileURLToPath(new URL(name+'/typed/'+id.slice(2).replace('.mjs','.mts'),base)))
    const program=ts.createProgram(typed,{strict:true,types:[],lib:['lib.es2022.d.ts'],libReplacement:false,
      target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
      verbatimModuleSyntax:true,erasableSyntaxOnly:true,isolatedModules:true,sourceMap:true,inlineSources:true,noEmitOnError:true})
    assert.deepEqual(ts.getPreEmitDiagnostics(program),[])
    const emit={}
    assert.equal(program.emit(undefined,(file,bytes)=>{if(file.endsWith('.mjs'))emit['./'+file.split('/').at(-1)]=bytes}).emitSkipped,false)
    assert.deepEqual(emit,source)
  }else{
    assert.match(source[state],/Promise.resolve\(0\)/)
    source[state]=source[state].replace('Promise.resolve(0)','Promise.resolve(7)')
  }
  assert.match(source[entry],/import \{ ready \} from ['"]\.\/state.mjs['"]/)
  assert.match(source[entry],/const point = new Point\(ready\)/)
  const awaited=Number(/Promise\.(?:resolve|reject)\((\d+)\)/.exec(source[state])[1])
  const scalar=Number(/export const ready = (\d+)/.exec(source[state])[1]), failed=source[state].includes('Promise.reject')
  const e=compile(source),d=describeLinkedModuleCapability(e)
  const [c,p]=[entry,state].map(url=>e.modules.find(m=>m.url===url))
  assert.deepEqual(c.aliases,[['ready',binding]]);assert.deepEqual(p.exports,[['ready',binding]])
  assert.deepEqual(c.steps.find(s=>s[0]==='owned-class-construct')[3],['cell',binding])
  assert.equal(d.ownedComposition.constructorScalarReads,1)
  const m=createLinkedModuleStepper(e,port),rows=[]
  for(let row;(row=m.step());)rows.push(row)
  const body=r=>r.signals.filter(s=>['owned-constructor-enter','owned-call','owned-array-allocation'].includes(s.kind))
  assert(rows.slice(0,2).every(r=>!body(r).length))
  const actual=m.result()
  const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',fileURLToPath(new URL('native.mjs',base)),name],
    {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
  assert.deepEqual(actual.trace.map(([,x])=>x),native.trace)
  const abstract=checkTlaClassCertificate(generateTlaClassTape([['start','source'],[failed?'reject':'settle','source',failed?awaited:scalar],
    ...(failed?[]:[['release','source'],['consumer','consumer',null,false]])]))
  if(failed){
    assert.equal(actual.rejection,abstract.reason)
    assert.equal(actual.rejectionOrigin,state)
    assert.equal(actual.output,undefined)
    assert(rows.every(r=>!body(r).length))
  }else{
    assert.equal(actual.output.value,abstract.exports.total)
    assert.equal(native.ports.latest,abstract.exports.total)
    assert.equal(native.ports.withHole,classArrayValue(scalar,true).total)
    const signals=rows.at(-1).signals
    assert(signals.findIndex(s=>s.kind==='intrinsic-dependency-settled')<signals.findIndex(s=>s.kind==='owned-constructor-enter'))
    assert.deepEqual(signals.filter(s=>s.kind==='owned-constructor-enter').map(s=>s.argument),[{kind:'number',value:scalar}])
    assert.deepEqual(signals.filter(s=>s.kind==='owned-call').map(s=>s.argument),
      [[{kind:'undefined'},8],abstract.exports.raw.map(raw),classArrayValue(scalar,true).raw.map(raw)])
  }
  const forged=structuredClone(e), changed=forged.modules.find(m=>m.url===entry).steps.find(s=>s[0]==='owned-class-construct')
  changed[3]=['cell',entry+':latest']
  assert.throws(()=>createLinkedModuleStepper(forged,port),/Invalid linked bounded owned class\/array composition/)
  assert.throws(()=>compile({...source,[state]:source[state].replace(/ready = \d+/,'ready = undefined')}),/Expected scalar provider literal/)
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(rows))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,port).result,actual)
  histories.push({e,witness,actual})
}
const [,zero,,alt]=histories
assert.deepEqual(zero.actual,alt.actual)
assert.throws(()=>replayLinkedModulePrefix(alt.e,{...alt.witness,prefix:zero.witness.prefix},port),/prefix mismatch/)
console.log('4 imported Construct projections: typed re-emit, ready scalar 7/0, sparse arity and failed provider')
