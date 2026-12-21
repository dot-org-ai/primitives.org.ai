import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=resolve(process.argv[2],'experiments/durable-follow-up')
const load=name=>import(pathToFileURL(resolve(dir,name)))
const {compileNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {createLinkedModuleStepper,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await load('linked-module-envelope.mjs')
const {createAsyncTranslationWitness,verifyAsyncTranslationWitness}=await load('async-translation-witness.mjs')
const entry='./entry.mjs', left='./left.mjs', right='./right.mjs', owners=[left,right]
const src=Object.fromEntries([entry,...owners].map(name=>[name,readFileSync(resolve(dir,`lexical-callable-fixtures/async-witness/${name}`),'utf8')]))
const {envelope}=compileNamespaceSourceMapping(src,entry)
const exportRead={module:entry,export:'latest',cell:entry+':latest',type:'number'}
const sel={module:left,factory:'make',closure:'work',result:'sequence'}
const witness=createAsyncTranslationWitness(src[left],envelope,sel)
assert.deepEqual(verifyAsyncTranslationWitness(src[left],envelope,sel,witness),witness)

// Independent source lowering for this fixed authored pair, not derived
// from its target instructions or event records. Administrative delivery
// has a separate owned waiting queue, then body, then caller observation.
const init=()=>({
 state:{[left]:{capture:7,arg:2,visible:4,body:'waiting-body',waiting:true},
        [right]:{capture:11,arg:5,visible:8,body:'waiting-body',waiting:true}},
 trace:[[left,4],[right,8]],
})
const choices={
 [left]:(delta,reply)=>delta<reply?delta+1:reply+10,
 [right]:(delta,reply)=>reply<delta?reply+1:delta+10,
}
const advance=(m,owner,phase,reply)=>{
 const cell=m.state[owner]
 if(phase==='delivery'){
  assert.equal(cell.waiting,true)
  cell.waiting=false
 }else if(phase==='body'){
  assert.equal(cell.body,'waiting-body')
  assert.equal(cell.waiting,false)
  cell.body=reply.fulfilled?'fulfilled':'rejected'
  if(reply.fulfilled)cell.capture+=choices[owner](cell.arg,reply.value)
 }else{
  assert.equal(cell.waiting,false)
  if(cell.body==='fulfilled'){
   cell.visible=cell.capture
   m.trace.push([owner,cell.visible])
  }else m.failed=true
  cell.body=null
  cell.arg=null
  if(!m.failed&&owners.every(o=>m.state[o].body===null)){
   m.published=true
   for(const o of owners)m.trace.push([entry,m.state[o].visible])
  }
 }
}
function project(after){
 return Object.fromEntries(owners.map(owner=>{
  const frame=after.asyncClosureFrames.find(f=>f.module===owner)
  const lexical=after.capturedParameters.find(p=>p.closure===owner+':work')
  const cell=after.cells.find(c=>c.id===owner+':sequence')
  assert.equal(lexical.factory,owner+':make')
  assert.equal(lexical.parameter,'x')
  assert.equal(cell.contents.kind,'number')
  if(frame){
   assert.equal(frame.closure,owner+':work')
   assert.equal(frame.output,owner+':sequence')
  }
  const active=after.suspendedAwaits.find(r=>r.owner===owner)
  if(active)assert.equal(active.occurrence,1)
  return [owner,{capture:lexical.value,arg:frame?.argument??null,visible:cell.contents.value,
   body:frame?.phase??null,waiting:Boolean(active)}]
 }))
}
const phases=['deliver-namespace-fixture','resume-async-closure','resume-async-closure-caller']
function compare(replies){
 const opts={fixtureReplies:replies,exportRead}, m=createLinkedModuleStepper(envelope,opts)
 const model=init(), records=[], observed=[], checkpoints=[]
 let bridgeStarted=false, compared=0
 for(let i=0;i<64;i++){
  const before=m.snapshot()
  const row=m.step()
  if(!row)break
  records.push(row)
  const phase=phases.indexOf(row.job.kind)
  const owner=row.job.url
  if(phase>=0){
   assert.equal(phase,compared%3)
   assert.equal(owner,owners[Math.floor(compared/3)])
   bridgeStarted=true
   assert.deepEqual(project(before),model.state)
   assert.deepEqual(observed,model.trace)
   const reply=replies.find(r=>r.owner===owner)
   assert.equal(row.job.occurrence,reply.occurrence)
   if(phase===0)checkpoints.push(model.trace.map(([,v])=>v))
   advance(model,owner,['delivery','body','caller'][phase],reply)
   assert.deepEqual(project(row.after),model.state)
   const writes=row.signals.filter(s=>s.kind==='write-parameter-cell')
   assert.equal(writes.length,phase===1&&reply.fulfilled?1:0)
   if(writes[0]){
    assert.equal(writes[0].before,project(before)[owner].capture)
    assert.equal(writes[0].after,model.state[owner].capture)
    const beforeArg=project(before)[owner].arg
    const expectedReads=owner===left?
      ['argument','reply',beforeArg<reply.value?'argument':'reply']:
      ['reply','argument',reply.value<beforeArg?'reply':'argument']
    assert.deepEqual(writes[0].reads,expectedReads)

   }
   const terminalCell=row.after.cells.find(c=>c.id===entry+':latest')
   assert.deepEqual(terminalCell.contents,model.published?{kind:'number',value:model.state[left].visible}:{kind:'uninitialized'})
   compared++
  }
  observed.push(...row.signals.filter(s=>s.kind==='observe').map(s=>[s.module,s.value.value]))
  if(phase>=0)assert.deepEqual(observed,model.trace)
 }
 assert(bridgeStarted)
 assert.equal(compared,6)
 const outcome=m.result()
 assert.deepEqual(outcome.trace,model.trace)
 assert.equal(outcome.status,model.failed?'FixtureRejection':'ok')
 assert.equal(outcome.output?.value,model.failed?undefined:model.state[left].visible)
 return {opts,records,outcome,projection:{
  trace:model.trace.map(([,v])=>v),checkpoints,awaits:checkpoints.length,
  ...(model.failed?{reason:'fixture'}:{latest:model.state[left].visible}),
 }}
}
const reply=(owner,value)=>({owner,occurrence:1,fulfilled:value!==null,...(value!==null?{value}:{})})
const bounded=Array.from({length:10},(_,n)=>n)
const checked=[]
for(const l of [...bounded,null])for(const r of bounded){
 const {outcome}=compare([reply(left,l),reply(right,r)])
 const leftBranch=l===null?'reject':l>2?'argument':'reply',rightBranch=r<5?'reply':'argument'
 // A second, compact independent affine relation checks the finite case table:
 // mutation is constant on the argument-selected region, affine on the reply region.
 const leftProjection=l===null?null:leftBranch==='argument'?10:l+17
 const rightProjection=rightBranch==='reply'?r+12:26
 assert.equal(outcome.output?.value??null,leftProjection)
 assert.deepEqual(outcome.trace[ l===null?2:3 ],[right,rightProjection])
 checked.push({left:l,right:r,leftBranch,rightBranch,leftProjection,rightProjection,status:outcome.status})
}
assert.equal(new Set(checked.map(row=>row.left+':'+row.right)).size,110)
assert.deepEqual([...new Set(checked.map(r=>r.leftBranch))],['reply','argument','reject'])
assert.deepEqual([...new Set(checked.map(r=>r.rightBranch))],['reply','argument'])

const authored=compare([reply(left,4),reply(right,9)])
const before=authored.records.findIndex(r=>r.job.kind==='deliver-namespace-fixture')
const witnessForReplay={format:linkedReplayWitnessFormat,envelope,prefix:authored.records.slice(0,before)}
assert.equal(replayLinkedModulePrefix(envelope,witnessForReplay,authored.opts).result,null)
const stale={...authored.opts,fixtureReplies:[{...reply(left,4),occurrence:2},reply(right,9)]}
assert.throws(()=>createLinkedModuleStepper(envelope,stale),/inactive or stale|fixture/i)
assert.throws(()=>replayLinkedModulePrefix(envelope,witnessForReplay,stale),/inactive or stale|fixture/i)
if(process.argv.includes('--wire-projection')) console.log('INDEPENDENT_ASYNC_PROJECTION '+JSON.stringify(
  [4,1,null].map(value=>compare([reply(left,value),reply(right,9)]).projection)))
if(process.argv.includes('--certificate'))console.log(JSON.stringify({format:'finite-direct-async-projection/1',scope:'d044e387 known pair; left 0-9 or reject, right 0-9',checked}))
console.log('111 scripted runs (666 exact projected steps), equal source/model observations, stale first occurrence refused')
