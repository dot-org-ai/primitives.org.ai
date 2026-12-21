import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {derivedModel,derivedControls} from './check-derived-construct-model.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const source=n=>readFileSync(new URL('lexical-callable-fixtures/owned-record/derived/'+n+'.mjs',dir),'utf8')
const entry='./entry.mjs', read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const failure=source('base-throw')
const runs=[]
for(const [text,specs] of [
  [source('success'),[{arg:7,delta:2},{arg:11,delta:2},{arg:3,plain:true}]],
  [source('before'),[{arg:9,delta:2,before:true}]],
  [failure,[{arg:9,delta:2,failure:42}]],
  [failure.replace('super(initial + 2)','super(initial + 5)'),[{arg:9,delta:5,failure:42}]],
]){
  const expectations=specs.map(derivedModel)
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'derived-class'}))
  const m=createLinkedModuleStepper(envelope,read),prefix=[]
  for(let r;(r=m.step());) prefix.push(r)
  const out=m.result(),s=prefix.flatMap(x=>x.signals)
  const defs=s.filter(x=>x.kind==='owned-class-define')
  const proto=Object.fromEntries(defs.map(x=>[x.cell.slice(entry.length+1),x.prototype]))
  const base=s.filter(x=>x.kind==='owned-constructor-enter')
  const expectedBase=expectations.flatMap(x=>x.events.filter(e=>e[0]==='base')).map(([,cls,target,arg])=>[cls,target,arg,proto[target]])
  assert.deepEqual(base.map(x=>[x.class.slice(entry.length+1),(x.newTarget??x.class).slice(entry.length+1),x.argument.value,x.prototype]),expectedBase)
  const order=s.filter(x=>['owned-derived-enter','owned-constructor-enter','owned-constructor-write','owned-derived-this-bind',
    'owned-constructor-bind','owned-derived-this-error','owned-constructor-throw'].includes(x.kind))
  const writes=order.filter(x=>x.kind==='owned-constructor-write')
  assert.deepEqual(writes.map(x=>[x.key,x.value.value]),expectations.flatMap(x=>x.events.filter(e=>e[0]==='write').map(e=>e.slice(1))))
  if(specs.length>1){
    const frames=order.filter(x=>x.kind==='owned-derived-this-bind')
    const binds=order.filter(x=>x.kind==='owned-constructor-bind')
    for(let i=0;i<2;i++) {
      assert.equal(base[i].receiver,frames[i].receiver)
      assert.equal(frames[i].receiver,binds[i].receiver)
      assert(order.indexOf(base[i])<order.indexOf(frames[i])&&order.indexOf(frames[i])<order.indexOf(binds[i]))
    }
    assert.notEqual(base[0].receiver,base[1].receiver)
    const refs=s.filter(x=>x.kind==='owned-member-reference')
    assert.deepEqual(refs.slice(0,3).map(x=>x.receiver),base.map(x=>x.receiver))
    assert.equal(new Set(refs.slice(0,3).map(x=>x.target)).size,1)
    assert.deepEqual(out.trace.map(([,v])=>v),[expectations[0].fields.raw,expectations[1].fields.raw,expectations[2].fields.raw,expectations[0].scalar+1,expectations[1].fields.raw])
    assert.equal(out.output.value,expectations[1].scalar+2)
  }else{
    assert(!order.some(x=>x.kind==='owned-derived-this-bind'||x.kind==='owned-constructor-bind'))
    assert.equal(order[0].thisState,'uninitialized')
    assert.equal(m.snapshot().cells.find(x=>x.id===entry+':child').contents.kind,'uninitialized')
    assert.deepEqual(out.trace.map(([,v])=>v),[7])
    assert.equal(out.output,undefined)
    assert.equal(order.at(-1).completion?.value??order.at(-1).error,expectations[0].error)
  }
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,out)
  runs.push({out,witness})
}
assert.deepEqual(runs[2].out,runs[3].out)
assert.throws(()=>replayLinkedModulePrefix(runs[3].witness.envelope,{...runs[3].witness,prefix:runs[2].witness.prefix},read),/prefix mismatch/)
console.log('4 real derived Construct projections plus '+derivedControls()+' native source controls')
