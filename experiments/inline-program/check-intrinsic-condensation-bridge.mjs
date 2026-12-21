import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const url=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',url))
const {lowerLinkedModuleEnvelope,describeLinkedModuleCapability,createLinkedModuleStepper,replayLinkedModulePrefix,linkedReplayWitnessFormat}=
  await import(new URL('linked-module-envelope.mjs',url))
const [entry,left,right,external]=['entry','left','right','external'].map(n=>'./'+n+'.mjs')
const read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const opts={asyncDag:'intrinsic-condensation',namespaces:true}
// Independently choose DFS tree/root from the ordered source requests. An on-stack
// edge is the back edge; the reverse in-tree dependency on an async module does wait.
function sourceCase(text) {
  const graph=Object.fromEntries(Object.entries(text).map(([id,source])=>[id,
    [...source.matchAll(/^import\b[^\n]*?(['"])(\.\/[^'"]+)\1/gm)].map(m=>m[2])]))
  const stack=[], entered=new Set(), order=[], back=[]
  function visit(id) {
    if(stack.includes(id)) { back.push([stack.at(-1),id]); return }
    if(entered.has(id)) return
    entered.add(id); stack.push(id)
    for(const child of graph[id]) visit(child)
    stack.pop(); order.push(id)
  }
  visit(entry)
  assert.equal(back.length,1)
  const root=back[0][1]
  const leftRunsFirst=order.indexOf(left)<order.indexOf(right)
  const readsLive=/observe\(value\)/.test(text[right])
  const fail=readsLive&&!leftRunsFirst
  const first=leftRunsFirst?[2,1,3]:[1,3]
  const observed=[...first,33]
  if(!fail) {
    observed.push(7,11)
    if(!leftRunsFirst) observed.push(2)
    observed.push(99)
  }
  return {root,leftRunsFirst,fail,observed}
}
for(const mode of ['tailsuccess','tailtdz','rootsuccess']) {
  const sources=Object.fromEntries([entry,left,right,external].map(k=>[k,readFileSync(new URL('lexical-callable-fixtures/intrinsic-condensation/'+mode+'/'+k.slice(2),url),'utf8')]))
  const ref=sourceCase(sources)
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(sources,entry,opts))
  const descriptor=describeLinkedModuleCapability(envelope)
  assert.equal(descriptor.intrinsicReadiness.component.cycleRoot,ref.root)
  const m=createLinkedModuleStepper(envelope,read)
  const prefix=[m.step()]
  const initial=prefix[0].after
  assert.deepEqual(initial.queue.map(j=>j.url),[right,external])
  assert.equal(initial.records.find(r=>r.id===left).pending,ref.leftRunsFirst?0:1)
  assert.equal(initial.cells.find(c=>c.id===left+':value').contents.kind,ref.leftRunsFirst?'number':'uninitialized')
  for(let r;(r=m.step());) prefix.push(r)
  assert.deepEqual(m.result().trace.map(([,v])=>v),ref.observed)
  assert.equal(m.result().status,ref.fail?'ReferenceError':'ok')
  assert.equal(m.result().output?.value,ref.fail?undefined:100)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,m.result())
  // Same member set, genuine alternative root; neither root claim nor its implied
  // lexical readiness may be substituted while replaying this exact source.
  for(const r of witness.prefix[0].after.records) if([left,right].includes(r.id)) r.root=ref.root===left?right:left
  assert.throws(()=>replayLinkedModulePrefix(envelope,witness,read),/prefix mismatch/)
}
console.log('3 exact cyclic source/target projections and 3 alternate-root prefix refusals')
