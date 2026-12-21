import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {checkModel, modelPublication, scalarCases as s} from './check-typed-port-publication.mjs'

const lines=readFileSync(process.argv[2],'utf8').split('\n').filter(l=>l.startsWith('INDEPENDENT_TYPED_PORT '))
assert.equal(lines.length,1)
const measured=JSON.parse(lines[0].slice('INDEPENDENT_TYPED_PORT '.length))
assert.equal(measured.pendingRejected,true)
assert.equal(modelPublication(true,false,s.undefined,s.false).status,'uninitialized')
assert.equal(modelPublication(false,true,s.undefined,s.false).status,'missing')
assert.deepEqual(measured.ready,s.undefined)
const inputs=[[s.false,s.string],[s.string,s.undefined],[s.null,s.string],[s.undefined,s.false],[s.null,s.undefined]]
assert.deepEqual(measured.lanes,inputs.map(([a,b])=>{
  const {status,...projection}=modelPublication(true,true,a,b)
  assert.equal(status,'returned')
  return projection
}))
console.log({...checkModel(), exactWireProjections:inputs.length})
