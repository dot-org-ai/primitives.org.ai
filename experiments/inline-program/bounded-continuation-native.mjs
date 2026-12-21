import assert from 'node:assert/strict'
const operators={
  '&&':async (l,r)=>(await l()) && (await r()),
  '||':async (l,r)=>(await l()) || (await r()),
  '??':async (l,r)=>(await l()) ?? (await r()),
}
const take=(op,v)=>op==='&&'?Boolean(v):op==='||'?!v:v===null
let total=0
for(const op of Object.keys(operators)) for(const lhs of [null,false,0,'',7])
for(const leftReject of [false,true]) for(const rightReject of [false,true]){
  const nativeTape=[]
  let finishLeft,failLeft,finishRight,failRight
  const left=new Promise((resolve,reject)=>{finishLeft=resolve;failLeft=reject})
  const right=new Promise((resolve,reject)=>{finishRight=resolve;failRight=reject})
  const native=operators[op](async()=>{nativeTape.push('await L');return left},
    async()=>{nativeTape.push('await R');return right})
    .then(value=>({kind:'value',value}),value=>({kind:'throw',value}))
  const state={pending:'L', frame:'branch',tape:['await L'],outcome:null}
  function reply(site,reject,value){
    if(state.pending!==site)return false
    state.pending=null
    if(site==='L'&&!reject&&take(op,value)){
      state.frame=null;state.pending='R';state.tape.push('await R')
    }else {
      state.frame=null;state.outcome={kind:reject?'throw':'value',value}
    }
    return true
  }
  assert.deepEqual(nativeTape,state.tape)
  const snapshot=structuredClone(state)
  assert.equal(reply('R',false,99),false);assert.deepEqual(state,snapshot)
  reply('L',leftReject,leftReject?'left throw':lhs)
  if(leftReject)failLeft('left throw')
  else finishLeft(lhs)
  for(let n=0;n<8;n++)await Promise.resolve()
  assert.deepEqual(nativeTape,state.tape)
  if(state.pending==='R'){
    reply('R',rightReject,rightReject?'right throw':11)
    if(rightReject)failRight('right throw')
    else finishRight(11)
  }
  assert.deepEqual(await native,state.outcome)
  total++
}
assert.equal(total,60)
console.log('60 bounded source/native and frame trace scenarios agree')
