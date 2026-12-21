import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
const file=(p)=>pathToFileURL(resolve(p,'experiments/durable-follow-up/settled-aggregate.mjs'))
const {reduceSettledAggregate:moduleReduce}=await import(file(process.argv[2]))
const {reduceSettledAggregate:valueReduce}=await import(file(process.argv[3]))
let n=0
for(const values of [[8,13],[17,1]]) for(const mode of ['all','race','allSettled','any'])
for(const a of [false,true]) for(const b of [false,true]) {
  if(!a&&!b&&['all','race'].includes(mode)) continue
  const inputs=[[a,values[0]],[b,values[1]]]
  const descriptor={mode,inputs}
  const prefixes=[0,1,2].map(i=>moduleReduce(descriptor,i))
  assert.deepEqual([0,1,2].map(i=>valueReduce(descriptor,i,{functionScalars:true})),prefixes)
  const native=await Promise[mode](inputs.map(([ok,v])=>ok?Promise.resolve(v):Promise.reject(v)))
    .then(payload=>({fulfilled:true,payload}),err=>({fulfilled:false,payload:
      err instanceof AggregateError?{name:err.name,errors:err.errors}:err}))
  assert.deepEqual(prefixes.flatMap(p=>p.completion?[p.completion]:[]),[native])
  n++
}
assert.equal(n,28)
console.log(n,'alternate native matrix fixtures match both actual reducer imports')
