import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {competingRejectionOracle} from './check-competing-intrinsic-rejection-order.mjs'

const url=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',url))
const {lowerLinkedModuleEnvelope,createLinkedModuleStepper,replayLinkedModulePrefix,linkedReplayWitnessFormat}=
  await import(new URL('linked-module-envelope.mjs',url))
const owners={slow:{reason:21,jobs:['then','adopt','forward','then','resume']},
  fast:{reason:42,jobs:['then','then','resume']},peer:{reason:73,jobs:['then','then','resume']}}
const id=n=>'./'+n+'.mjs'
let total=0
for(const [mode,names] of [['slowfirst',['slow','fast']],['fastfirst',['fast','slow']],
  ['fasttie',['fast','peer']],['peertie',['peer','fast']]]) {
  const entry=id(mode)
  const sources=Object.fromEntries([mode,...names].map(n=>[id(n),readFileSync(new URL('lexical-callable-fixtures/competing-rejections/'+n+'.mjs',url),'utf8')]))
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(sources,entry,{asyncDag:'intrinsic-competing-siblings-dag',namespaces:true}))
  const read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
  const machine=createLinkedModuleStepper(envelope,read)
  const oracle=competingRejectionOracle(names.map(n=>({id:id(n),...owners[n]})))
  const prefix=[machine.step()]
  let i=0,settled=0
  for(let row;(row=machine.step());) {
    prefix.push(row)
    const kind=row.job.kind==='settle'?'leaf-settled':row.job.kind
    assert.deepEqual([row.job.url,kind],oracle.events[i++])
    if(kind==='leaf-settled') settled++
    const state=new Map(row.after.records.map(r=>[r.id,r.failure]))
    if(!settled) assert.equal(state.get(entry),undefined)
    else assert.deepEqual(state.get(entry),{value:oracle.parentError,origin:oracle.errors[0][0]})
    for(const [n,[owner,reason]] of oracle.errors.entries())
      if(n<settled) assert.deepEqual(state.get(owner),{value:reason,origin:owner})
      else assert.equal(state.get(owner),undefined)
  }
  assert.equal(i,oracle.events.length)
  total+=i
  const result=machine.result()
  assert.equal(result.output,undefined)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,result)
  // A genuine late leaf's whole failure record is not the parent failure, even when its shape is valid.
  const records=witness.prefix.at(-1).after.records
  records.find(r=>r.id===entry).failure=structuredClone(records.find(r=>r.id===oracle.errors[1][0]).failure)
  assert.throws(()=>replayLinkedModulePrefix(envelope,witness,read),/prefix mismatch/)
}
console.log(total+' exact linked jobs across 4 scenarios; 4 late-record replay refusals')
