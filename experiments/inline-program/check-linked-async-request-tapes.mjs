import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {sourceTape} from './check-async-generator-request-tapes.mjs'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const entry='./entry.mjs', read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const tag=v=>v===undefined?{kind:'undefined'}:{kind:typeof v,value:v}
const samples=[]
for(const [file,tape,jobs] of [
  ['entry',[['next',90],['return',23],['next',88]],['intrinsic','yield','return-await']],
  ['next-next-return',[['next',90],['next',88],['return',23]],['intrinsic','yield','yield','return-await']]
]){
  const text=readFileSync(new URL('lexical-callable-fixtures/owned-record/async-generator-direct/'+file+'.mjs',dir),'utf8')
  const model=sourceTape(tape)
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'owned-async-generator-queue'}))
  const stepper=createLinkedModuleStepper(envelope,read),prefix=[]
  for(let row;(row=stepper.step());)prefix.push(row)
  const signals=prefix.flatMap(r=>r.signals)
  assert.deepEqual(prefix[0].signals.filter(s=>s.reaction==='queued').map(s=>[s.request,s.depth]),tape.map(([op],i)=>[op,i+1]))
  const outcomes=kind=>signals.filter(s=>s.kind===kind).map(({done,value})=>({done,value}))
  for(const kind of ['owned-queued-async-settled','owned-queued-async-delivered']){
    assert.deepEqual(outcomes(kind),model.results.map(({done,value})=>({done,value:tag(value)})))
  }
  assert.deepEqual(prefix.filter(r=>r.job.kind==='owned-queued-async-turn').map(r=>r.job.reaction),jobs)
  const result=stepper.result()
  assert.equal(result.output.value,23)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,result)
  samples.push({envelope,witness})
}
const [{witness},{envelope,witness:correct}]=samples
assert.throws(()=>replayLinkedModulePrefix(envelope,{...correct,prefix:witness.prefix},read),/prefix mismatch/)
console.log('2 actual /32 ordered tapes; equal scalar publication, distinct settlement/deferred prefixes')
