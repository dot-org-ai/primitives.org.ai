import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createRequire} from 'node:module'
import {fileURLToPath,pathToFileURL} from 'node:url'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const fixture=new URL('lexical-callable-fixtures/owned-record/class-array-local-composition/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,describeLinkedModuleCapability,runLinkedModuleDispatch,
  replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const entry='./entry.mjs'
const source=Object.fromEntries([entry].map(id=>[id,readFileSync(new URL('emitted/'+id.slice(2),fixture),'utf8')]))
const ts=createRequire(new URL('typescript-tool-anchor.cjs',dir))('typescript')
assert.equal(ts.version,'5.9.3')
const typed=fileURLToPath(new URL('typed/entry.mts',fixture))
const program=ts.createProgram([typed],{strict:true,types:[],lib:['lib.es2022.d.ts'],libReplacement:false,
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  verbatimModuleSyntax:true,erasableSyntaxOnly:true,isolatedModules:true,sourceMap:true,inlineSources:true,noEmitOnError:true})
assert.deepEqual(ts.getPreEmitDiagnostics(program),[])
const bytes=[]
assert.equal(program.emit(undefined,(name,data)=>{if(name.endsWith('.mjs'))bytes.push(data)}).emitSkipped,false)
assert.deepEqual(bytes,[source[entry]])
const original=JSON.parse(execFileSync('node',['--max-old-space-size=32',fileURLToPath(new URL('native.mjs',fixture))],
  {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
const numeric=v=>Number.isInteger(v)&&v>=0&&v<=9999
const atom=v=>Array.isArray(v)&&v.length===2&&v[0]==='number'&&numeric(v[1])
const bindings=/^[a-zA-Z][a-zA-Z0-9]*$/
const port={exportRead:{module:entry,export:'copied',type:'number',cell:entry+':copied'}}
const compile=s=>lowerLinkedModuleEnvelope(compileStaticGraph(s,entry,{ownedRecords:'class-array-local-composition'}))

// Independent ordered local role induction over this admitted program view.
// Each definition records the inferred role and private known array width.
function projectProgram(e){
  assert.equal(e.modules.length,1)
  const [m]=e.modules
  assert.equal(m.url,entry)
  for(const k of ['requests','aliases','namespaces'])assert.deepEqual(m[k],[])
  const role=new Map(),width=new Map(), rawArities=[],reads=[]
  const define=(id,kind,len)=>{
    assert(id.startsWith(entry+':')&&bindings.test(id.slice(entry.length+1)))
    assert(!role.has(id)&&m.cells.some(([cell])=>cell===id))
    role.set(id,kind)
    if(len!==undefined)width.set(id,len)
  }
  const require=(id,kind)=>assert.equal(role.get(id),kind)
  const out={module:entry,classes:0,instances:0,arrays:0,arraySlots:0,classCalls:0,
    spreadCalls:0,classArgumentReads:0,steps:m.steps.length}
  function span(item,form){
    if(atom(item)||form==='array'&&item.length===1&&['hole','owned-undefined'].includes(item[0]))return 1
    if(item[0]==='owned-array-spread'){
      require(item[1],'array')
      return width.get(item[1])
    }
    assert(form==='actual'&&item[0]==='owned-property'&&item.length===3)
    require(item[1],'instance');assert.equal(item[2],'raw')
    reads.push([item[1],item[2]])
    return 1
  }
  for(const [op,id,body,arg] of m.steps){
    if(op==='owned-class-def'){define(id,'class');out.classes++;continue}
    if(op==='owned-record-def'){
      assert.equal(body,'ordinary');assert.equal(arg[2],'owned-default-pair')
      define(id,'default-callable');continue
    }
    if(op==='owned-class-construct'){
      require(body,'class');assert(numeric(arg));define(id,'instance');out.instances++;continue
    }
    if(op==='owned-array-def'){
      const len=body.reduce((n,item)=>n+span(item,'array'),0)
      assert(len<=8);out.arrays++;out.arraySlots+=len;define(id,'array',len);continue
    }
    assert(['observe','init'].includes(op))
    const [kind,owner,key,operands]=op==='observe'?id:body
    if(kind==='cell')require(owner,'scalar')
    else if(kind==='owned-member-call'){
      require(owner,'instance');assert(operands.every(atom));out.classCalls++
    }else if(kind==='owned-spread-call'){
      require(owner,'default-callable');assert(key.some(a=>a[0]==='owned-array-spread'))
      const count=key.reduce((n,a)=>n+span(a,'actual'),0)
      assert(count<=2,'expanded actual budget');rawArities.push(count);out.spreadCalls++
    }else assert(atom(op==='observe'?id:body))
    if(op==='init')define(id,'scalar')
  }
  for(const [,id] of m.exports)require(id,'scalar')
  out.classArgumentReads=reads.length
  for(const [name,cap] of [['classes',2],['instances',4],['arrays',8],['classCalls',8],['spreadCalls',8],['arraySlots',24],['steps',30]])assert(out[name]<=cap)
  return {counts:out,rawArities,reads}
}
const runs=[]
for(const alternate of [false,true]){
  const input={...source,[entry]:alternate?source[entry].replace('const one = [,];','const one = [undefined];'):source[entry]}
  const e=compile(input), d=describeLinkedModuleCapability(e), p=projectProgram(e)
  assert.deepEqual(p.counts,d.ownedComposition)
  assert.deepEqual(p.rawArities,[2,1,2])
  assert.deepEqual(p.reads,[[entry+':point','raw'],[entry+':point','raw']])
  const m=createLinkedModuleStepper(e,port), rows=[]
  for(let row;(row=m.step());)rows.push(row)
  const result=m.result()
  const calls=rows.flatMap(row=>row.signals).filter(s=>s.kind==='owned-call')
  assert.deepEqual(calls.map(c=>c.argument),[[{kind:'undefined'},8],[7],[7,{kind:'undefined'}]])
  assert.deepEqual(calls.map(c=>c.argument.length),p.rawArities)
  const outputs=Object.fromEntries(Object.keys(original.ports).map(name=>[name,
    runLinkedModuleDispatch({descriptor:d,envelope:e},{exportRead:{module:entry,export:name,type:'number',cell:entry+':'+name}}).output.value]))
  assert.deepEqual({trace:result.trace.map(([,v])=>v),ports:outputs},{trace:original.trace,ports:original.ports})
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(rows))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,port).result,result)
  for(const edit of [
    steps=>steps.find(op=>op[0]==='owned-array-def'&&op[1]===entry+':empty')[2]=[['hole'],['hole']],
    steps=>steps.find(op=>op[0]==='init'&&op[1]===entry+':latest')[2][2][0]=['owned-property',entry+':sparse','raw'],
  ]){
    const invalid=structuredClone(e);edit(invalid.modules[0].steps);assert.throws(()=>projectProgram(invalid))
    assert.throws(()=>createLinkedModuleStepper(invalid,port),/Invalid linked bounded owned class\/array composition/)
  }
  assert.throws(()=>runLinkedModuleDispatch({descriptor:{...d,ownedComposition:{...d.ownedComposition,arraySlots:4}},envelope:e},port),/descriptor mismatch/)
  runs.push({e,result,witness})
}
const [a,b]=runs
assert.deepEqual(a.result,b.result)
assert.throws(()=>replayLinkedModulePrefix(b.e,{...b.witness,prefix:a.witness.prefix},port),/prefix mismatch/)
console.log('2 real local compositions: independent roles/expanded arities agree, identical output but different sparse source replay')
