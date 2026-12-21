import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const fixture=new URL('lexical-callable-fixtures/owned-record/class-array-composition/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,describeLinkedModuleCapability,runLinkedModuleDispatch,
  replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const entry='./entry.mjs',state='./state.mjs'
const source=Object.fromEntries([entry,state].map(id=>[id,readFileSync(new URL('emitted/'+id.slice(2),fixture),'utf8')]))
if(process.argv[3]){
  const ts=await import(pathToFileURL(resolve(process.argv[3],'experiments/durable-follow-up/portable-ts.mjs')))
  const typed=Object.fromEntries([entry,state].map(id=>[id.replace('.mjs','.mts'),
    readFileSync(new URL('typed/'+id.slice(2).replace('.mjs','.mts'),fixture),'utf8')]))
  const checked=ts.emitTypeScriptModuleArtifact(typed).moduleArtifact
  assert.equal(checked.entry,entry)
  assert.deepEqual(checked.javascript,source)
}
const original=JSON.parse(execFileSync('node',['--max-old-space-size=32',fileURLToPath(new URL('native.mjs',fixture))],
  {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
const numeric=v=>Number.isInteger(v)&&v>=0&&v<=9999
const atom=v=>Array.isArray(v)&&v.length===2&&v[0]==='number'&&numeric(v[1])
const bindings=/^[a-zA-Z][a-zA-Z0-9]*$/
const port={exportRead:{module:entry,export:'explicitResult',type:'number',cell:entry+':explicitResult'}}
const compile=s=>lowerLinkedModuleEnvelope(compileStaticGraph(s,entry,{ownedRecords:'class-array-composition'}))

// Independent actual Linked Program projection, using a definite prior local
// binding check in this observed fragment. Not a validator for class internals.
function checkedEnvelope(e){
  const m=new Map(e.modules.map(row=>[row.url,row]))
  const c=m.get(e.entry),p=m.get(state)
  assert.equal(m.size,2);assert.equal(e.entry,entry)
  assert.deepEqual(p.requests,[]);assert.deepEqual(c.requests,[p.url])
  assert.deepEqual(p.aliases,[]);assert.deepEqual(p.namespaces,[]);assert.deepEqual(c.namespaces,[])
  const counters={provider:p.url,consumer:c.url,classes:0,instances:0,classCalls:0,arrays:0,arraySlots:0,spreadCalls:0,scalarJoins:0,steps:0}
  const seen=new Map()
  const keys=new Set()
  const define=(module,id,kind)=>{
    assert(id.startsWith(module.url+':')&&bindings.test(id.slice(module.url.length+1)))
    assert(module.cells.some(([cell])=>cell===id)&&!keys.has(id))
    keys.add(id);seen.set(id,kind)
  }
  const aliases=new Set(c.aliases.map(([name,cell])=>{
    assert(bindings.test(name)&&p.exports.some(([,id])=>id===cell))
    return cell
  }))
  const familyRows=[]
  for(const module of [p,c]){
    const families=new Set()
    for(const [op,...args] of module.steps){
      counters.steps++
      if(op==='owned-class-def'){
        assert.equal(module,p);define(p,args[0],'class');counters.classes++;families.add('class')
      }else if(op==='owned-class-construct'){
        assert.equal(module,p);assert.equal(seen.get(args[1]),'class');assert(numeric(args[2]))
        define(p,args[0],'instance');counters.instances++;families.add('class')
      }else if(op==='owned-record-def'){
        assert.equal(module,c);assert.equal(args[1],'ordinary');assert.equal(args[2][2],'owned-default-pair')
        define(c,args[0],'formal-default');families.add('array/default')
      }else if(op==='owned-array-def'){
        assert.equal(module,c);assert(args[1].every(x=>atom(x)||x.length===1&&['hole','owned-undefined'].includes(x[0])))
        define(c,args[0],'array');counters.arrays++;counters.arraySlots+=args[1].length;families.add('array/default')
      }else{
        assert(['observe','init'].includes(op),'outside own linked operation family')
        const v=args.at(-1)
        if(v[0]==='cell'){
          assert.equal(module,c);assert(aliases.has(v[1]));assert.equal(seen.get(v[1]),'scalar');counters.scalarJoins++
        }else if(v[0]==='owned-member-call'){
          assert.equal(module,p);assert.equal(seen.get(v[1]),'instance');assert(v[3].length<=2&&v[3].every(atom));counters.classCalls++
        }else if(v[0]==='owned-spread-call'){
          assert.equal(module,c);assert.equal(seen.get(v[1]),'formal-default')
          const [spread]=v[2];assert.equal(v[2].length,1);assert.equal(spread[0],'owned-array-spread')
          assert.equal(seen.get(spread[1]),'array');counters.spreadCalls++
        }else assert(atom(v),'unsupported scalar operand')
        if(op==='init')define(module,args[0],'scalar')
      }
    }
    assert(module.exports.every(([,cell])=>cell.startsWith(module.url+':')&&seen.get(cell)==='scalar'))
    familyRows.push([module.url,...families])
  }
  assert.deepEqual(familyRows,[[state,'class'],[entry,'array/default']])
  for(const [fact,min,max] of [['classes',1,1],['instances',1,4],['arrays',1,8],['arraySlots',0,24],
    ['spreadCalls',1,8],['classCalls',1,8],['steps',2,30],['scalarJoins',1,4]])assert(counters[fact]>=min&&counters[fact]<=max)
  return counters
}
const runs=[]
for(const alt of [false,true]){
  const input={...source,[entry]:alt?source[entry].replace('[undefined, 8]','[, 8]'):source[entry]}
  const e=compile(input),descriptor=describeLinkedModuleCapability(e)
  assert.deepEqual(checkedEnvelope(e),descriptor.ownedComposition)
  const m=createLinkedModuleStepper(e,port),steps=[]
  for(let s;(s=m.step());)steps.push(s)
  const result=m.result()
  const programPorts=Object.fromEntries(Object.keys(original.ports).map(name=>[name,
    runLinkedModuleDispatch({descriptor,envelope:e},{exportRead:{module:entry,export:name,type:'number',cell:entry+':'+name}}).output.value]))
  assert.deepEqual({trace:result.trace.map(([,v])=>v),ports:programPorts},original)
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(steps))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,port).result,result)
  const falseClaim=structuredClone(descriptor);falseClaim.ownedComposition.scalarJoins++
  assert.throws(()=>runLinkedModuleDispatch({descriptor:falseClaim,envelope:e},port),/descriptor mismatch/)
  for(const edit of [
    e=>e.modules.find(x=>x.url===state).exports.push(['raw',state+':left']),
    e=>e.modules.find(x=>x.url===entry).steps.find(op=>op[0]==='owned-array-def')[2]=Array.from({length:25},()=>['hole']),
  ]){
    const changed=structuredClone(e);edit(changed);assert.throws(()=>checkedEnvelope(changed))
    assert.throws(()=>createLinkedModuleStepper(changed,port),/Invalid linked bounded owned class\/array composition/)
  }
  assert.throws(()=>compile({...input,[entry]:'await Promise.resolve(0);\n'+input[entry]}),/Unsupported owned record syntax/)
  runs.push({e,result,witness})
}
const [a,b]=runs
assert.deepEqual(a.result,b.result)
assert.throws(()=>replayLinkedModulePrefix(b.e,{...b.witness,prefix:a.witness.prefix},port),/prefix mismatch/)
console.log('2 real linked class/array certificates, same scalar ports but different raw sparse/explicit operand history')
