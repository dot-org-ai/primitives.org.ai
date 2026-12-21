import assert from 'node:assert/strict'

const stages=['leaf','relay','eager','deferred']
const result=(owner,state)=>state.stages[owner]
const blank=(phase='inactive')=>({phase,starts:0,cell:false})
export const initial=()=>({stages:Object.fromEntries(stages.map(s=>[s,blank()])),frontier:[]})
const edge=Object.freeze({leaf:null,relay:'leaf',eager:'relay',deferred:'relay'})
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const finishable=({phase})=>phase==='pending'
const refusal=/illegal frontier transition/
const reject=()=>{throw new Error('illegal frontier transition')}
const ready=(record,state)=>edge[record]===null||result(edge[record],state).cell
function enqueue(state,id){
  if(!ready(id,state))reject()
  const destination=result(id,state)
  destination.phase='pending'
  destination.starts++
  state.frontier.push(id)
}
// Small direct abstract transition semantics. Only leaf may fail, with either
// numeric reason; other owners are bounded effect-free reads of required cells.
export function reduce(source,action){
  const next=structuredClone(source)
  const [kind,who,reason]=action
  if(kind==='attach'){
    if(!['deferred','eager'].includes(who)||action.length!==2||result(who,next).phase!=='inactive')reject()
    result(who,next).phase='waiting'
    if(result('leaf',next).phase==='inactive'){
      result('relay',next).phase='waiting'
      enqueue(next,'leaf')
    }
    const relay=result('relay',next)
    if(relay.phase==='success')enqueue(next,who)
    if(relay.phase==='failure')Object.assign(result(who,next),{phase:'failure',error:{...relay.error}})
  }else if(kind==='finish'||kind==='throw'){
    if((kind==='finish'&&action.length!==2)||(kind==='throw'&&(action.length!==3||who!=='leaf'||![0,42].includes(reason))))reject()
    if(next.frontier[0]!==who||!finishable(result(who,next)))reject()
    next.frontier.shift()
    if(kind==='throw'){
      const error={owner:who,reason}
      Object.assign(result(who,next),{phase:'failure',error})
      // Topological ordering permits inherited failure only along actual edge.
      for(const id of stages.slice(1)){
        const self=result(id,next),dep=result(edge[id],next)
        if(self.phase==='waiting'&&dep.phase==='failure')Object.assign(self,{phase:'failure',error:{...dep.error}})
      }
    }else{
      if(!ready(who,next))reject()
      Object.assign(result(who,next),{phase:'success',cell:true})
      for(const id of stages.slice(1))if(edge[id]===who&&result(id,next).phase==='waiting')enqueue(next,id)
    }
  }else reject()
  return next
}

function invariant(state){
  const {stages:map,frontier}=state
  assert.equal(new Set(frontier).size,frontier.length)
  for(const id of stages){
    const s=map[id],d=map[edge[id]]
    assert.equal(frontier.includes(id),s.phase==='pending')
    assert(s.starts===0||s.starts===1)
    assert.equal(s.cell,s.phase==='success')
    if(s.phase==='pending'||s.phase==='success')assert(d===undefined||d.cell)
    if(s.phase==='failure'){
      assert.equal(s.error.owner,'leaf')
      if(d)assert.deepEqual(s.error,d.error)
    }
    if(s.phase==='waiting')assert(d&&!['success','failure'].includes(d.phase))
  }
}

const operations=[
  ['attach','eager'],['attach','deferred'],
  ...stages.map(id=>['finish',id]),['throw','leaf',0],['throw','leaf',42],
]
// Separate declarative frontier guard; avoid deriving allowed actions from
// reducer throws when enumerating. Compares each reachable state exhaustively.
function admissible(s,op){
  const [kind,id]=op
  if(kind==='attach')return s.stages[id].phase==='inactive'
  return s.frontier[0]===id
}
export function checkCertificate(tape){
  let state=initial()
  invariant(state)
  for(const {action,after} of tape){
    assert(operations.some(x=>same(x,action))&&admissible(state,action),'illegal claimed edge')
    const want=reduce(state,action)
    invariant(want)
    assert.deepEqual(after,want)
    state=want
  }
  return state
}
export const tape=ops=>{
  let s=initial()
  return ops.map(action=>({action,after:s=reduce(s,action)}))
}
if(process.argv[1]?.endsWith('/check-neutral-frontier-certificate.mjs')){
  const seen=new Map(), stack=[{state:initial(),tape:[]}]
  let legal=0, denied=0
  while(stack.length){
    const {state,tape}=stack.pop(),key=JSON.stringify(state)
    if(seen.has(key))continue
    seen.set(key,tape)
    assert.deepEqual(checkCertificate(tape),state)
    for(const action of operations){
      if(!admissible(state,action)){assert.throws(()=>reduce(state,action),refusal);denied++;continue}
      const after=reduce(state,action)
      invariant(after);legal++
      stack.push({state:after,tape:[...tape,{action,after}]})
    }
  }
  const success=tape([['attach','eager'],['attach','deferred'],...stages.map(id=>['finish',id])])
  const failed=tape([['attach','eager'],['throw','leaf',42],['attach','deferred']])
  const reused=tape([['attach','eager'],['finish','leaf'],['finish','relay'],['finish','eager'],['attach','deferred'],['finish','deferred']])
  assert.deepEqual(checkCertificate(success).stages,checkCertificate(reused).stages)
  assert.notDeepEqual(success,reused)
  for(const [source,mutate] of [
    [success,t=>t[2].action=['finish','deferred']],
    [success,t=>t[1].after.stages.relay.cell=true],
    [success,t=>t[2].after.stages.leaf.starts=2],
    [failed,t=>t[2].after.stages.deferred.error.reason=0],
    [failed,t=>t[2].after.stages.eager.error.owner='relay'],
  ]){
    const copy=structuredClone(source);mutate(copy)
    assert.throws(()=>checkCertificate(copy))
  }
  console.log(JSON.stringify({states:seen.size,legal,denied,mutants:5}))
}
