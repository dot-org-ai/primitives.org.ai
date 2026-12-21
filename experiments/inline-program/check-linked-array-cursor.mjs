import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {cursorControls,cursorModel,spreadProjection} from './check-array-cursor-source-model.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {advanceArrayCursor}=await import(new URL('portable-array-cursor.mjs',dir))
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const u={kind:'undefined'}
let checked=0
for(const hole of [true,false])for(const hasSecond of [true,false]) for(const shrink of [0,1,2,3]) {
  const indices=[...(hole?[]:[{i:0,value:undefined,configurable:true}]),...(hasSecond?[{i:1,value:7,configurable:true}]:[]) ,
    {i:2,value:11,configurable:true}]
  const expected=cursorModel({length:3,writable:true,indices},[['next'],['shrink',shrink],['next'],['next'],['next'],['grow',6],['next']])
  const state={length:3,slots:Array.from({length:6},(_,i)=>indices.find(x=>x.i===i)?
    {present:true,value:indices.find(x=>x.i===i).value??u}:{present:false})}
  const c1={index:0,done:false},c2={index:0,done:false}, reads=[]
  const observed=[]
  const next=()=>{
    const get=(a,i)=>{assert.equal(a,state);reads.push(i);return a.slots[i].present?a.slots[i].value:u}
    const plain=advanceArrayCursor(state,c1,u)
    const adapter=advanceArrayCursor(state,c2,u,get)
    assert.deepEqual(adapter,plain)
    observed.push(adapter)
  }
  next();state.length=shrink;next();next();next();state.length=6;next()
  assert.deepEqual(observed,expected.filter(x=>['done','item'].includes(x[0])).map(x=>x[0]==='done'?{done:true,value:u}:{done:false,value:x[3]??u}))
  assert.deepEqual(reads,expected.filter(x=>x[0]==='item').map(x=>x[1]))
  checked++
}

const src=n=>readFileSync(new URL('lexical-callable-fixtures/owned-record/array-spread/'+n+'.mjs',dir),'utf8')
const entry='./entry.mjs',read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const compile=t=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:t},entry,{ownedRecords:'array-spread'}))
const first=src('entry'), dense=first.replace('const a = [,5]','const a = [undefined,5]').replace("Reflect.ownKeys(a)[0] === '1'","Reflect.ownKeys(a)[0] === '0'")
const runs=[]
for(const [text,abort,own] of [[first,false,false],[dense,false,true],[first.replace('[...alias]','[...a]'),false,false],[src('abrupt'),true,true]]){
  const e=compile(text), m=createLinkedModuleStepper(e,read),prefix=[]
  for(let r;(r=m.step());)prefix.push(r)
  const sig=prefix.flatMap(r=>r.signals),result=m.result()
  const spreads=sig.filter(s=>s.kind==='owned-array-spread').map(s=>s.values.map(x=>x.kind==='undefined'?u:x.value))
  const ini={length:2,writable:true,indices:[...(own?[{i:0,value:undefined,configurable:true}]:[]),{i:1,value:5,configurable:true}]}
  const expected=spreadProjection(cursorModel(ini,[['next'],['next'],['next']]),2)
  if(abort){
    assert.deepEqual(spreads,[[9]])
    assert.deepEqual(result.trace.map(([,v])=>v),[7,8])
    const g=sig.find(s=>s.kind==='owned-getter-throw')
    assert.equal(g.completion.value,42)
    assert(sig.indexOf(sig.find(s=>s.kind==='owned-array-spread'))<sig.indexOf(g))
    assert(!sig.some(x=>x.kind==='owned-ordinary-frame'))
    assert.equal(result.output,undefined)
  }else{
    assert.deepEqual(spreads,[expected.values.map(v=>v??u),[9,5],[9],[9]])
    assert.equal(expected.typedAdmitted,false)
    assert.deepEqual(result.trace.map(([,v])=>v),[u,true,true,23,u,15])
    assert.equal(result.output.value,22)
    assert(m.snapshot().cells.find(c=>c.id===entry+':first').contents.fields.some(([k,v])=>k==='0'&&v.kind==='undefined'))
  }
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,read).result,result)
  runs.push({result,witness})
}
assert.deepEqual(runs[0].result,runs[1].result)
assert.deepEqual(runs[0].witness.prefix,runs[1].witness.prefix)
assert.deepEqual(runs[0].result,runs[2].result)
assert.throws(()=>replayLinkedModulePrefix(runs[2].witness.envelope,{...runs[2].witness,prefix:runs[0].witness.prefix},read),/prefix mismatch/)
const bad=compile('function pair(a,b){return a+b;} const a=[,5]; observe(pair(...a)); export const latest = 7;')
assert.throws(()=>{const m=createLinkedModuleStepper(bad,read);while(m.step()){}},/Expanded arguments outside bounded ordinary numeric frame/)
console.log(checked+' actual cursor ABI rows, 4 linked journeys, numeric hole admission refusal, '+cursorControls()+' independent native controls')
