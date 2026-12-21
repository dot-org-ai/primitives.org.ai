import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'

const obs=(values,kind,value)=>[...values,[kind,value]]
const base={phase:'init',objects:[],frame:null,trace:[],output:null,reason:null}
// One closed authored interpreter. The abstract allocation name 0 is an
// alpha-renamable relation, not a JavaScript heap pointer or receipt.
function move(s,event){
  const [op,v]=event
  if(op==='allocate'){
    assert.equal(s.phase,'init')
    assert([0,7].includes(v))
    return {...s,phase:'prepared',objects:[{handle:0,raw:v}],frame:{receiver:0,alias:0,items:[0,undefined],index:0},
      trace:obs(s.trace,'constructor',v)}
  }
  if(op==='pre-read'){
    assert.equal(s.phase,'prepared')
    const frame=s.frame
    assert.equal(frame.index,0)
    return {...s,phase:'pending',frame:{...frame,index:1},trace:obs(s.trace,'pre',frame.items[0])}
  }
  if(op==='reject'){
    assert.equal(s.phase,'pending')
    return {...s,phase:'failed',reason:v}
  }
  if(op==='fulfill'){
    assert.equal(s.phase,'pending')
    assert([0,7].includes(v))
    return {...s,phase:'resume',value:v}
  }
  assert.equal(op,'consume')
  assert.equal(s.phase,'resume')
  const {receiver,alias,items,index}=s.frame
  const before=s.objects.find(x=>x.handle===receiver), newValue=before.raw+s.value
  const objects=s.objects.map(x=>x.handle===alias?{...x,raw:newValue}:x)
  const observed=objects.find(x=>x.handle===receiver).raw
  assert.equal(index,1)
  const tail=items[index], final=observed+(tail??3)
  return {...s,phase:'done',objects,frame:{...s.frame,index:2},trace:obs(obs(s.trace,'post',observed),'cursor',tail),output:final}
}
export function sourceFrameTape(events){
  let s=base
  return events.map(event=>({event,after:s=move(s,event)}))
}
export function checkSourceFrame(tape){
  let state=base
  for(const {event,after} of tape){
    state=move(state,event)
    assert.deepEqual(after,state)
    assert(state.objects.length<=1)
    assert(state.output===null||state.phase==='done')
  }
  return state
}
const latch=()=>{
  let resolve,reject
  const promise=new Promise((a,b)=>{resolve=a;reject=b})
  return {resolve,reject,promise}
}
async function native(initial,value,fails){
  const temp=mkdtempSync(join(tmpdir(),'owned-frame-source-'))
  const gate=latch(), parked=latch(), trace=[]
  const text=`
class Point {constructor(x){this.raw=x;frameTrace.push(['constructor',x]);}}
const point=new Point(${initial}), alias=point;
const cursor=[0,,].values();
frameTrace.push(['pre',cursor.next().value]);
parkedFrame();
const next=await heldFrame;
alias.raw += next;
const observed=point.raw;
frameTrace.push(['post',observed]);
const tail=cursor.next().value;
frameTrace.push(['cursor',tail]);
export const latest=observed+(tail??3);
`
  try{
    writeFileSync(join(temp,'entry.mjs'),text)
    Object.assign(globalThis,{frameTrace:trace,parkedFrame:()=>parked.resolve(),heldFrame:gate.promise})
    const p=import(pathToFileURL(join(temp,'entry.mjs'))).then(ns=>['ok',ns.latest],reason=>['reject',reason])
    await parked.promise
    assert.deepEqual(trace,[['constructor',initial],['pre',0]])
    if(fails)gate.reject(value);else gate.resolve(value)
    const expected=checkSourceFrame(sourceFrameTape([['allocate',initial],['pre-read'],[fails?'reject':'fulfill',value],
      ...(fails?[]:[['consume']])]))
    assert.deepEqual(await p,fails?['reject',expected.reason]:['ok',expected.output])
    assert.deepEqual(trace,expected.trace)
  }finally{
    for(const k of ['frameTrace','parkedFrame','heldFrame'])delete globalThis[k]
    rmSync(temp,{force:true,recursive:true})
  }
}
if(process.argv[1]?.endsWith('/check-preawait-owned-frame-source.mjs')){
  for(const initial of [0,7])for(const value of [0,7])for(const failure of [false,true])await native(initial,value,failure)
  const good=sourceFrameTape([['allocate',7],['pre-read'],['fulfill',0],['consume']])
  const rejects=sourceFrameTape([['allocate',7],['pre-read'],['reject',0]])
  for(const mut of [
    t=>t[1].after.frame.alias=1,
    t=>t[1].after.frame.index=0,
    t=>t[2].after.objects.push({handle:1,raw:7}),
    t=>t[2].after.output=10,
  ]){const copy=structuredClone(good);mut(copy);assert.throws(()=>checkSourceFrame(copy))}
  assert.throws(()=>checkSourceFrame([...rejects,good.at(-1)]))
  console.log('8 authored native frame cases, 5 declined finite certificates for clone/cursor/early output and reject continuation')
}
