import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const base=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const prim=name=>import(pathToFileURL(resolve(process.env.ORDINARY_PROGRAM_CUT_ROOT,name)))
const {readSource}=await prim('contract.mjs')
const {encodeOrdinaryProgramCut,readOrdinaryProgramCut,interpretOrdinaryProgramCut}=await prim('ordinary-program-cut.mjs')
const {parse}=await import(pathToFileURL(resolve(process.env.INLINE_PROGRAM_YAML)))
const {deriveInlineOrdinaryDiagnostic,verifyInlineOrdinaryDiagnostic}=await import(new URL('inline-graphdl-certificate.mjs',base))
const {runOrdinaryProgramCut}=await import(new URL('ordinary-program-cut-adapter.mjs',base))
const select={entry:'./entry.mjs',functionName:'choose'},reader={parse,readSource}
const raw=readFileSync(new URL('inline-ordinary-fixtures/choose.yaml',base),'utf8')
const emit=(yaml)=>{
  const record=deriveInlineOrdinaryDiagnostic(yaml,select,reader)
  verifyInlineOrdinaryDiagnostic(yaml,select,reader,record)
  return encodeOrdinaryProgramCut(record.envelope)
}
const encode=x=>new TextEncoder().encode(JSON.stringify(x))
const independent=interpretOrdinaryProgramCut
let reads=0
const linked=bytes=>runOrdinaryProgramCut(bytes,{readOrdinaryProgramCut(value){
  assert.equal(value,bytes)
  reads++
  return readOrdinaryProgramCut(value)
}})
for(const [delta,want] of [[7,12],[8,13],[9,14]]){
  const bytes=emit(raw.replace('pivot + 7','pivot + '+delta))
  const snapshot=bytes.slice()
  const shape=readOrdinaryProgramCut(bytes)
  assert.deepEqual(shape.effects,[['observe','number',1]])
  assert.deepEqual(shape.result,['latest','number'])
  assert.deepEqual(shape.dependencies,[])
  assert.deepEqual(shape.limits,{modules:1,instructions:3,expressionNodes:20,expressionDepth:6,calls:2})
  for(const consumer of [independent,linked])assert.deepEqual(consumer(bytes),{result:want,effects:[['observe',7]]})
  assert.deepEqual(bytes,snapshot)
}
const bytes=emit(raw), shape=readOrdinaryProgramCut(bytes)
const reordered=encode(Object.fromEntries(Object.entries(shape).reverse()))
assert.notDeepEqual(reordered,bytes)
assert.deepEqual(readOrdinaryProgramCut(reordered),shape)
assert.deepEqual(independent(reordered),linked(reordered))
// Exact executable vector does not imply unique global canonicalization.
const invalid=[
  (x)=>{x.receipt={owner:'fixture'}},
  (x)=>{x.proof={type:'ordinary'}},
  (x)=>{x.result[1]='string'},
  (x)=>{x.effects[0][2]=2},
  (x)=>{x.limits.calls=1},
  (x)=>{x.dependencies=['service@1']},
]
for(const edit of invalid){
  const data=structuredClone(shape);edit(data);const other=encode(data)
  for(const consumer of [independent,linked])assert.throws(()=>consumer(other),/Invalid closed ordinary Program/)
}
for(const [body,want,obs] of [
  [['argument'],3,0],
  [['local','pivot'],5,2],
  [['number',12],12,12],
  [['add',['number',1],['number',2]],3,3],
]){
  // A valid capsule does not require any source diagnostic or permit.
  const envelope=structuredClone(shape.program)
  envelope.modules[0].steps[0][2][1][3]=body
  const payload=encodeOrdinaryProgramCut(envelope)
  for(const consumer of [independent,linked])assert.deepEqual(consumer(payload),{result:want,effects:[['observe',obs]]})
}
assert.equal(reads,14)
console.log('3 separately certified and 4 uncertified byte-identical consumer inputs; 12 contract-mutation refusals; alternate compact key order is admitted, not global canonicality')
