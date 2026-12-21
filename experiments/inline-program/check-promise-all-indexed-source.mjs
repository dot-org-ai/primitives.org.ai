import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const deferred=()=>{
  let resolve
  const promise=new Promise(r=>{resolve=r})
  return {promise,resolve}
}
// Three independently gated children. Terminal time is determined by the
// release tape; result positions are determined by the input mapping.
export function indexedRelation(tape,values){
  const input=Array(values.length).fill(undefined)
  let remaining=values.length, settled=null
  const snapshot=[]
  for(const [index,kind] of tape){
    assert.equal(input[index],undefined,'repeated abstract child completion')
    input[index]={kind,value:values[index]}
    remaining--
    if(!settled){
      if(kind==='reject')settled={kind,value:values[index]}
      else if(remaining===0)settled={kind:'fulfill',value:input.map(item=>item.value)}
    }
    snapshot.push({index,kind,settled})
  }
  return snapshot
}
async function native(tape,values){
  const gates=values.map(deferred)
  const effects=[], terminal=[]
  const delivered=values.map(deferred)
  const children=gates.map((g,index)=>g.promise.then(kind=>{
    effects.push([index,kind])
    if(kind==='reject')throw values[index]
    return values[index]
  }))
  // Attach these after Promise.all registrations so this pulse cannot precede
  // enqueue of its corresponding aggregate handler. No wall-clock races.
  const observed=Promise.all(children).then(
    value=>terminal.push({kind:'fulfill',value}),
    value=>terminal.push({kind:'reject',value}))
  children.forEach((p,i)=>p.then(delivered[i].resolve,delivered[i].resolve))
  const snapshots=[]
  for(const [index,kind] of tape){
    gates[index].resolve(kind)
    await delivered[index].promise
    await Promise.resolve()
    snapshots.push({index,kind,settled:terminal[0]??null})
  }
  await observed
  assert.deepEqual(effects,tape)
  assert.equal(terminal.length,1)
  return snapshots
}
if(process.argv[1]?.endsWith('/check-promise-all-indexed-source.mjs')){
  const values=[0,42,7]
  const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]
  const actual=process.argv[2]?(await import(pathToFileURL(resolve(process.argv[2],
    'experiments/durable-follow-up/settled-aggregate.mjs')))).reducePendingAggregate:null
  let count=0, checkedPrefixes=0
  for(const order of orders)for(let mask=0;mask<8;mask++){
    const tape=order.map(index=>[index,mask&(1<<index)?'reject':'fulfill'])
    const expected=indexedRelation(tape,values)
    assert.deepEqual(await native(tape,values),expected)
    if(actual){
      assert.deepEqual(actual('all',[],values.length).completion,null)
      checkedPrefixes++
      for(let i=0;i<tape.length;i++){
        const prefix=tape.slice(0,i+1).map(([slot,kind])=>[slot,kind==='fulfill',values[slot]])
        const state=actual('all',prefix,values.length)
        const {settled}=expected[i]
        assert.equal(state.state.settled,Boolean(settled))
        assert.deepEqual(state.state.arrived,prefix.map(([slot])=>slot))
        assert.deepEqual(state.state.slots,values.map((_,slot)=>{
          const found=prefix.find(row=>row[0]===slot)
          return found?{fulfilled:found[1],payload:found[2]}:null
        }))
        assert.deepEqual(state.completion,settled!==expected[i-1]?.settled&&settled?
          {fulfilled:settled.kind==='fulfill',payload:settled.value}:null)
        checkedPrefixes++
      }
    }
    count++
  }
  console.log(count+' authored Promise.all indexed tapes; actual pending helper prefixes: '+checkedPrefixes)
}
