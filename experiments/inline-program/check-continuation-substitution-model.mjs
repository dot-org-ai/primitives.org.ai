import assert from 'node:assert/strict'

// This model receives *already authorized, interpreted* fixture receipts.
// Its identity comparison has no authentication or external authority role.
const normal = {kind:'normal'}
const pendingThrow = {kind:'throw', value:1}
const returnOne = {kind:'return', value:1}
const innerContinue = {kind:'continue', target:'inner'}
const outerBreak = {kind:'break', target:'outer'}
const terminal = ['return','throw']
const completion = [normal,pendingThrow,returnOne,innerContinue,outerBreak]
const cases = {owner:['A','B'],activation:[1,2],site:[1,2],occurrence:[1,2]}
const keys=Object.keys(cases)
const coordinates=keys.reduce((all,key)=>all.flatMap(scope=>cases[key].map(value=>({...scope,[key]:value}))),[{}])
const owned=(a,b)=>keys.every(key=>a[key]===b[key])

// Source side: checkpoint denotes suspension in a cleanup, with body
// completion and lexical unwind path still intact. Resume is a partial
// operation; invalid identity is absent, not a language throw.
function source(snapshot, delivery, mutation) {
 const {scope,body,labels}=snapshot
 if(!keys.filter(k=>k!==mutation).every(k=>scope[k]===delivery.scope[k]))return undefined
 const next=delivery.outcome
 const chosen=mutation==='lose-precedence'?body:next.kind==='normal'?body:next
 const events=[['cleanup-delivered',scope]]
 if(chosen.kind==='normal')return {events,result:{kind:'resume-body'}}
 if(terminal.includes(chosen.kind))return {events,result:chosen}
 for(const label of labels)if(label===chosen.target)return {events,result:{...chosen,label}}
 return undefined
}

// Target: restore the parked frame, reconcile exact identity, perform a
// cleanup completion transition, then dispatch the structured result. This
// reducer independently encodes precedence and has no source-model imports.
function target(state,message) {
 if(state.phase!=='parked'||!owned(state.resumeSlot,message.key)) return undefined
 const after={phase:'dispatch',selected:state.pending,trace:[['cleanup-delivered',state.resumeSlot]]}
 switch(message.signal.kind){
  case 'normal': break
  case 'return': case 'throw': case 'break': case 'continue':
   after.selected=message.signal;break
  default:return undefined
 }
 switch(after.selected.kind){
  case 'normal':
   return {events:after.trace,result:{kind:'resume-body'}}
  case 'return':case 'throw':
   return {events:after.trace,result:after.selected}
  default:{
   const position=state.outerLabels.indexOf(after.selected.target)
   if(position<0)return undefined
   return {events:after.trace,result:{...after.selected,label:state.outerLabels[position]}}
  }
 }
}

let examined=0,valid=0
for(const scope of coordinates)for(const received of coordinates)for(const body of completion)for(const outcome of completion){
 for(const labels of [['inner','outer'],['outer']]){
  const snapshot={scope,body,labels}, delivery={scope:received,outcome}
  const actual=target({phase:'parked',resumeSlot:scope,pending:body,outerLabels:labels},{key:received,signal:outcome})
  assert.deepEqual(actual,source(snapshot,delivery))
  examined++; if(actual!==undefined)valid++
 }
}
const [slot]=coordinates, progress={scope:slot,body:pendingThrow,labels:['inner','outer']}
const witness={scope:slot,outcome:returnOne}
assert.deepEqual(source(progress,witness).result,returnOne)
assert.notDeepEqual(source(progress,witness,'lose-precedence'),source(progress,witness))
for(const key of keys){
 const other={...slot,[key]:cases[key].find(v=>v!==slot[key])}
 const msg={scope:other,outcome:returnOne}
 assert.equal(source(progress,msg),undefined)
 assert.notEqual(source(progress,msg,key),undefined,key)
}
assert.equal(target({phase:'complete',resumeSlot:slot,pending:pendingThrow,outerLabels:['inner']},{key:slot,signal:returnOne}),undefined)

console.log(JSON.stringify({comparisons:examined,admittedTransitions:valid,killedMutants:5}))
