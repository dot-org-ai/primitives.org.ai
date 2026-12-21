import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {reduceOwnedMemberUpdate}=await import(new URL('owned-member-call.mjs',dir))
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const stages=['reference','get','rhs','add','set']
const err=origin=>({kind:'throw',reason:'number',value:stages.indexOf(origin)+31})
const normal=value=>({kind:'normal',value})
// An independent algebra of ordered first-abrupt prefixes, retaining state effects.
function specification(receiver,left,right,faults){
  const first=stages.find(s=>faults.includes(s))
  const limit=first?stages.indexOf(first):stages.length-1
  const trace=stages.slice(0,limit+1).map(s=>s==='get'||s==='set'?[s,receiver]:[s])
  const sum=left+right
  return {trace,completion:first?err(first):{kind:'return',value:sum},
    state:{prior:1,newRaw:limit===4?sum+10:undefined}}
}
function execute(receiver,left,right,faults){
  const trace=[],state={prior:1,newRaw:undefined}
  const ref={receiver,key:'value'}
  function step(name,result,r){
    trace.push(r?[name,r.receiver]:[name])
    return faults.includes(name)?err(name):normal(result)
  }
  const completion=reduceOwnedMemberUpdate({
    reference:()=>step('reference',ref), get:r=>{assert.equal(r,ref);return step('get',left,r)},
    rhs:()=>step('rhs',right), apply:(a,b)=>step('add',a+b),
    set:(r,computed)=>{assert.equal(r,ref);state.newRaw=computed+10;return step('set',99,r)},
  })
  return {trace,completion,state}
}
let checked=0
for(const receiver of ['L','R']) for(const left of [0,7]) for(const right of [1,11])
for(let mask=0;mask<32;mask++){
  const faults=stages.filter((_,i)=>mask>>i&1)
  assert.deepEqual(execute(receiver,left,right,faults),specification(receiver,left,right,faults)); checked++
}
const entry='./entry.mjs', read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const load=f=>readFileSync(new URL('lexical-callable-fixtures/owned-record/compound/'+f+'.mjs',dir),'utf8')
const source=load('set-throw')
const known=[['success',load('success'),[7,90,8,18,11,5,11],13],
  ['get',load('get-throw'),[1,7],41],['rhs',load('rhs-throw'),[1,7,90],42],
  ['set',source,[1,7,90],43],['setchanged',source.replace('this.raw = v;','this.raw = v + 10;'),[1,7,90],43]]
const runs=[]
for(const [mode,src,trace,final] of known){
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:src},entry,{ownedRecords:'compound'}))
  const m=createLinkedModuleStepper(envelope,read),prefix=[]
  for(let r;(r=m.step());) prefix.push(r)
  const result=m.result(),all=prefix.flatMap(x=>x.signals)
  assert.deepEqual(result.trace.map(([,v])=>v),trace)
  const sig=all.filter(s=>['owned-update-reference','owned-update-add','owned-setter-enter','owned-setter-write','owned-getter-enter'].includes(s.kind))
  const ref=sig.filter(s=>s.kind==='owned-update-reference'), get=sig.filter(s=>s.kind==='owned-getter-enter')
  assert.equal(ref[0].receiver,get[0].receiver)
  if(mode==='success'){
    assert.equal(result.output.value,final)
    assert.deepEqual(sig.filter(s=>s.kind==='owned-update-add').map(s=>s.result),[8,13])
    assert.deepEqual(sig.filter(s=>s.kind==='owned-setter-write').map(s=>s.value.value),[18,23])
    assert.deepEqual(ref.map(s=>s.receiver),sig.filter(s=>s.kind==='owned-setter-enter').map(s=>s.receiver))
  } else {
    assert.equal(result.output,undefined)
    assert.equal(all.find(s=>['owned-getter-throw','owned-setter-throw'].includes(s.kind)).completion.value,final)
    const expected=mode==='get'?2:mode==='rhs'?3:6
    assert.equal(sig.length,expected)
    if(mode.startsWith('set')){
      assert.equal(sig.at(-1).value.value,mode==='set'?8:18)
      assert.equal(sig.at(-1).receiver,ref[0].receiver)
    }
  }
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,result)
  runs.push({result,witness})
}
assert.deepEqual(runs[3].result,runs[4].result)
assert.throws(()=>replayLinkedModulePrefix(runs[4].witness.envelope,{...runs[4].witness,prefix:runs[3].witness.prefix},read),/prefix mismatch/)
console.log(checked+' finite reducer traces, 5 linked projections, unchanged output but changed setter effects refused on replay')
