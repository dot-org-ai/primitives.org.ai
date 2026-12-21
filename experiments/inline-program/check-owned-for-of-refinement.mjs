import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {sourceShrink} from './check-array-length-source-model.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const src=readFileSync(new URL('lexical-callable-fixtures/owned-record/array-for-of/entry.mjs',dir),'utf8')
const alternate=src.replace('if (value === 5) break;','if (value === 5) continue;\n  if (value === 9) break;')
const entry='./entry.mjs',read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const tag=v=>v===undefined?{kind:'undefined'}:v
function drive(array,body){
  let length=array.length,index=0
  const slots=new Map(Object.keys(array).map(i=>[+i,array[i]])), gets=[],observed=[]
  let completion='exhausted'
  while(index<length){
    const i=index++, v=slots.get(i)
    gets.push([i,tag(v)])
    const r=body(v,{observe:n=>observed.push(tag(n)),write(k,n){slots.set(k,n);length=Math.max(length,k+1)},
      shrink(n){
        const m=sourceShrink({length,writable:true,requested:n,indices:[...slots.keys()].map(i=>({i,configurable:true}))})
        for(const [op,key] of m.trace) if(op==='deleted')slots.delete(key)
        length=m.length
      }})
    if(r==='break'){completion='break';break}
  }
  return {gets,observed,completion,length,slots}
}
function sourceModel(advance){
  const original=drive([1,2,3,4,5],(v,ops)=>{
    if(v===1){ops.write(1,8);return 'continue'}
    if(v===8)ops.shrink(3)
    ops.observe(v)
  })
  const sparse=drive([0,,5,9],(v,ops)=>{
    if(v===5)return advance?'continue':'break'
    if(v===9)return 'break'
    ops.observe(v)
  })
  const growing=drive([6],(v,ops)=>{if(v===6)ops.write(2,10);ops.observe(v)})
  const empty=drive([],(_,ops)=>ops.observe(99))
  return {ord:[original,sparse,growing,empty],trace:[...original.observed,original.length,...sparse.observed,sparse.length,...growing.observed],latest:original.slots.get(1)}
}
function sourceEffects(advance){
  const out=[], reads=[]
  const orig=[1,2,3,4,5]
  for(const v of orig){
    if(v===1){orig[1]=8;continue}
    if(v===8)orig.length=3
    out.push(v)
  }
  out.push(orig.length)
  const sparse=[0,,5,9]
  Object.defineProperty(sparse,3,{get(){reads.push(3);return 9}})
  for(const v of sparse){
    if(v===5){if(advance)continue;break}
    if(v===9)break
    out.push(tag(v))
  }
  out.push(sparse.length)
  const growing=[6]
  for(const v of growing){if(v===6)growing[2]=10;out.push(tag(v))}
  return {out,reads}
}
const runs=[]
for(const [text,advance] of [[src,false],[alternate,true]]){
  const expected=sourceModel(advance), native=sourceEffects(advance)
  assert.deepEqual(native.out,expected.trace)
  assert.deepEqual(native.reads,advance?[3]:[])
  const e=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'array-for-of'}))
  const m=createLinkedModuleStepper(e,read),prefix=[]
  for(let r;(r=m.step());)prefix.push(r)
  const out=m.result(),sig=prefix.flatMap(r=>r.signals)
  assert.deepEqual(out.trace.map(([,v])=>v),expected.trace)
  assert.equal(out.output.value,expected.latest)
  assert.deepEqual(sig.filter(x=>x.kind==='owned-for-of-next').map(x=>[x.cell,x.index,x.value.kind==='undefined'?tag(undefined):x.value.value]),
    expected.ord.flatMap((o,i)=>o.gets.map(([j,v])=>[entry+':'+['alias','sparse','growing','empty'][i],j,v])))
  assert.deepEqual(sig.filter(x=>x.kind==='owned-for-of-complete').map(x=>x.result),expected.ord.map(x=>x.completion))
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,read).result,out)
  runs.push({out,witness})
}
assert.deepEqual(runs[0].out,runs[1].out)
assert.throws(()=>replayLinkedModulePrefix(runs[1].witness.envelope,{...runs[1].witness,prefix:runs[0].witness.prefix},read),/prefix mismatch/)
const scopes=t=>compileStaticGraph({[entry]:t},entry,{ownedRecords:'array-for-of'})
assert.throws(()=>scopes('const a={};for(const x of a)observe(x);'),/Invalid owned for-of operands/)
assert.throws(()=>scopes('const x=[1];for(const x of x)observe(x);'),/lexical TDZ shadowing/)
assert.throws(()=>scopes('const a=[1];for(const x of a)observe(x.y);'),/Expected owned for-of scalar expression/)
console.log('2 native observations and actual linked live loop traces; equal scalar break-vs-continue extra read refused')
