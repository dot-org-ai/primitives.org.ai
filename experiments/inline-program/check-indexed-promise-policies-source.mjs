import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const gate=()=>{
  let open
  const promise=new Promise(r=>{open=r})
  return {open,promise}
}
// Independent bounded policy: first-arrival race vs fixed-index final
// allSettled. A delivered child effect is not an aggregate publication.
export function projectPolicy(mode,tape,values){
  const slots=Array(values.length).fill(null)
  let settled=null
  return tape.map(([i,kind],k)=>{
    assert.equal(slots[i],null)
    slots[i]=kind==='fulfilled'?{status:kind,value:values[i]}:{status:kind,reason:values[i]}
    if(mode==='race'&&k===0)settled={fulfilled:kind==='fulfilled',payload:values[i]}
    if(mode==='allSettled'&&k===values.length-1)settled={fulfilled:true,payload:slots.slice()}
    if(mode==='any'&&!settled){
      if(kind==='fulfilled')settled={fulfilled:true,payload:values[i]}
      else if(k===values.length-1)settled={fulfilled:false,payload:{name:'AggregateError',errors:slots.map(s=>s.reason)}}
    }
    return {arrived:tape.slice(0,k+1).map(([source])=>source),slots:slots.slice(),settled}
  })
}
async function run(mode,tape,values){
  const gates=values.map(gate), delivered=values.map(gate)
  const effects=[], settle=[]
  const children=gates.map((g,i)=>g.promise.then(kind=>{
    effects.push([i,kind])
    if(kind==='rejected')throw values[i]
    return values[i]
  }))
  const finished=Promise[mode](children).then(payload=>settle.push({fulfilled:true,payload}),payload=>settle.push({fulfilled:false,payload:mode==='any'?{name:payload.name,errors:payload.errors}:payload}))
  children.forEach((child,i)=>child.then(delivered[i].open,delivered[i].open))
  const samples=[]
  for(const [i,kind] of tape){
    gates[i].open(kind)
    await delivered[i].promise
    await Promise.resolve()
    samples.push(settle[0]??null)
  }
  await finished
  assert.equal(settle.length,1)
  assert.deepEqual(effects,tape)
  return samples
}
if(process.argv[1]?.endsWith('/check-indexed-promise-policies-source.mjs')){
  const runs=process.argv.includes('--any')?['any']:['allSettled','race']
  const repo=process.argv[2]?.startsWith('--')?null:process.argv[2]
  const actual=repo?(await import(pathToFileURL(resolve(repo,
    'experiments/durable-follow-up/settled-aggregate.mjs')))).reducePendingAggregate:null
  const values=[42,0,7],orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]
  let natives=0,prefixes=0
  for(const mode of runs)for(const order of orders)for(let flags=0;flags<8;flags++){
    const tape=order.map(i=>[i,flags&(1<<i)?'rejected':'fulfilled'])
    const expected=projectPolicy(mode,tape,values)
    assert.deepEqual(await run(mode,tape,values),expected.map(s=>s.settled))
    natives++
    if(!actual)continue
    for(let n=0;n<=tape.length;n++){
      const events=tape.slice(0,n).map(([i,k])=>[i,k==='fulfilled',values[i]])
      const {state,completion}=actual(mode,events,tape.length)
      const want=expected[n-1],prior=expected[n-2]
      assert.equal(state.settled,Boolean(want?.settled))
      assert.deepEqual(state.arrived,want?.arrived??[])
      assert.deepEqual(state.slots,(want?.slots??Array(values.length).fill(null)).map(s=>s&&({
        fulfilled:s.status==='fulfilled',payload:s.status==='fulfilled'?s.value:s.reason})))
      assert.deepEqual(completion,want?.settled&&want.settled!==prior?.settled?want.settled:null)
      prefixes++
    }
  }
  console.log(JSON.stringify({authoredNativeTapes:natives,helperPrefixes:prefixes}))
}
