import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'

const root = pathToFileURL(resolve(process.argv[2], 'experiments/durable-follow-up') + '/')
const {compileStaticGraph} = await import(new URL('static-esm-graph.mjs', root))
const {lowerLinkedModuleEnvelope,createLinkedModuleStepper} = await import(new URL('linked-module-envelope.mjs', root))
const files = new URL('lexical-callable-fixtures/intrinsic-interleave/', root)
const options = {asyncDag:'intrinsic-siblings-dag',namespaces:true}
for (const fails of [false,true]) {
  const entry = fails?'./failure.mjs':'./entry.mjs'
  const left = './left.mjs'
  const right = fails?'./rejected.mjs':'./right.mjs'
  const sources = Object.fromEntries([entry,left,right].map(k=>[k,readFileSync(new URL(k,files),'utf8')]))
  const envelope = lowerLinkedModuleEnvelope(compileStaticGraph(sources,entry,options))
  const m=createLinkedModuleStepper(envelope,{ exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'} })
  // Hand-derived stage tapes from source. Round-robin until exhaustion; adoption and
  // forwarding each occupy their own turn. Entry failure stops its dependency updates.
  const L=[['then',1,2],['then',2,3],['adopt',2,5],['forward',2,5],['then',3,5],['resume',null,8],['settle',null,null]]
  const R=[['then',1,fails?42:4],['then',2,fails?42:8],['resume',null,fails?42:13],['settle',null,fails?42:null]]
  const expected=[[entry,'start',null,null]]
  while(L.length||R.length) {
    if(L.length) expected.push([left,...L.shift()])
    if(R.length) expected.push([right,...R.shift()])
  }
  let pending=2
  let initial
  for(const job of expected) {
    const step=m.step()
    initial??=step
    assert.deepEqual([step.job.url,step.job.kind,step.job.stage??null,step.job.scalar??null],job)
    if(!fails&&job[1]==='settle') pending--
    assert.equal(step.after.records.find(r=>r.id===entry).pending,pending)
  }
  assert.deepEqual(initial.after.queue.map(j=>[j.url,j.kind]),[[left,'then'],[right,'then']])
  assert.equal(m.step(),null)
  assert.deepEqual(m.result().trace.map(([,v])=>v),fails?[1,2,11]:[1,2,22,11,99])
  if(fails) {
    assert.equal(m.result().output, undefined)
    assert.equal(m.result().rejection,42)
  } else assert.equal(m.result().output.value,100)
  // A leaf depending on its sibling no longer has the same initial-ready set.
  const chained=structuredClone(envelope)
  chained.modules.find(r=>r.url===right).requests.push(left)
  assert.throws(()=>createLinkedModuleStepper(chained),/topology/)
  assert.throws(()=>createLinkedModuleStepper(envelope,{fixtureReplies:[]}),/does not admit fixture replies/)
  if(fails) assert.throws(()=>compileStaticGraph({...sources,[left]:sources[left].replace('Promise.resolve(2)','Promise.reject(2)')},entry,options),/topology/)
}
console.log('24 exact jobs/frontiers, 2 outcomes, 5 admission negatives')
