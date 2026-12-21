import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {modelIntrinsicDiamond} from './intrinsic-diamond-source-model.mjs'
const url=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',url))
const {lowerLinkedModuleEnvelope,describeLinkedModuleCapability,createLinkedModuleStepper,replayLinkedModulePrefix,linkedReplayWitnessFormat}=
  await import(new URL('linked-module-envelope.mjs',url))
const id=n=>'./'+n+'.mjs'
const [entry,left,right,shared]=['entry','left','right','shared'].map(id)
const opts={asyncDag:'intrinsic-dependency-dag',namespaces:true}
let steps=0
for(const mode of ['success','sharedreject','leftreject']) {
  const sources=Object.fromEntries([entry,left,right,shared].map(k=>[k,readFileSync(new URL('lexical-callable-fixtures/intrinsic-diamond/'+mode+'/'+k,url),'utf8')]))
  // Distinct, authored source tapes. No target metadata used to decide dependencies, effects or failure.
  const graph={
    [entry]:{requests:[left,right],before:99,jobs:[]},
    [left]:{requests:[shared],before:2,jobs:['then','then','resume'],after:22,
      ...(mode==='leftreject'?{reason:62}:{})},
    [right]:{requests:[shared],before:3,jobs:[]},
    [shared]:{requests:[],before:1,jobs:mode==='sharedreject'?['then','then','resume']:['then','adopt','forward','then','resume'],
      after:11,...(mode==='sharedreject'?{reason:61}:{})}
  }
  const reference=modelIntrinsicDiamond(entry,graph)
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(sources,entry,opts))
  const read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
  const m=createLinkedModuleStepper(envelope,read)
  const descriptor=describeLinkedModuleCapability(envelope)
  assert.deepEqual(descriptor.intrinsicReadiness.initiallyReady,reference.initialReady)
  const prefix=[m.step()]
  assert.deepEqual(prefix[0].after.queue.map(j=>j.url),reference.initialReady)
  for(const exp of reference.frames) {
    const row=m.step()
    prefix.push(row)
    assert.deepEqual([row.job.url,row.job.kind],[exp.id,exp.job])
    for(const [id,s] of Object.entries(exp.state)) {
      const rec=row.after.records.find(r=>r.id===id)
      if(s.failure) assert.deepEqual(rec.failure,{value:s.failure.reason,origin:s.failure.origin})
      // During failed-state propagation the dependency bookkeeping is no longer a
      // readiness signal. Compare still-live pending counts, not postfailure counters.
      if(s.status==='blocked') assert.equal(rec.pending,s.pending)
    }
    steps++
  }
  assert.equal(m.step(),null)
  const result=m.result()
  assert.deepEqual(result.trace.map(([,v])=>v),reference.trace)
  if(reference.state[entry].failure) {
    assert.equal(result.output,undefined)
    assert.equal(result.rejection,reference.state[entry].failure.reason)
  } else assert.equal(result.output.value,100)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,result)
  // Actual left module is reachable, but not eligible during the first frontier.
  witness.prefix[0].after.queue[0].url=left
  assert.throws(()=>replayLinkedModulePrefix(envelope,witness,read),/prefix mismatch/)
  // A back edge changes readiness; both sides refuse the off-profile cycle.
  const cyclic=structuredClone(graph)
  cyclic[shared].requests.push(left)
  assert.throws(()=>modelIntrinsicDiamond(entry,cyclic),/cycle/)
  const backEdge="import './left.mjs';"+String.fromCharCode(10)
  assert.throws(()=>compileStaticGraph({...sources,[shared]:backEdge+sources[shared]},entry,opts))
}
console.log(steps+' exact diamond jobs; 3 mismatched readiness-prefix refusals')
