import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {cycleRequestCertificate,checkCycleCertificate,bindingPublication} from './check-closed-import-cycle-certificate.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,describeLinkedModuleCapability,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const id=n=>'./'+n+'.mjs', caller=id('deferred'),target=id('entry'), left=id('left'),right=id('right')
const port={exportRead:{module:caller,export:'latest',type:'number',cell:caller+':latest'}}
const base=new URL('lexical-callable-fixtures/intrinsic-condensation/',dir)
const histories=[]
for(const [mode,value] of [['rootsuccess',7],['rootsuccess',0],['tailtdz',7],['tailtdz',0]]){
  const source=Object.fromEntries(['deferred','importleft','importright','entry','left','right','external'].map(n=>[id(n),readFileSync(new URL(mode+'/'+n+'.mjs',base),'utf8')]))
  source[left]=source[left].replace('value = 7','value = '+value)
  const graph=Object.fromEntries(['entry','left','right','external'].map(n=>[id(n),source[id(n)]]))
  const certificate=cycleRequestCertificate(graph,target)
  checkCycleCertificate(graph,target,certificate)
  assert.throws(()=>checkCycleCertificate(graph,target,{...certificate,root:certificate.root===left?right:left}))
  const lexical=certificate.edges.find(e=>e.from===right&&e.to===left&&e.exported==='value')
  assert(lexical)
  const binding=lexical.to+':'+lexical.exported
  const success=certificate.exit.indexOf(lexical.to)<certificate.exit.indexOf(lexical.from)
  const expected=bindingPublication(success?[['init',value],['read'],['done'],['namespace']]:[['read'],['caught']])
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(source,caller,{dynamic:'intrinsic-condensation'}))
  const descriptor=describeLinkedModuleCapability(envelope)
  assert.equal(descriptor.deferredIntrinsicDag.component.cycleRoot,certificate.root)
  const work=createLinkedModuleStepper(envelope,port), prefix=[]
  for(let row;(row=work.step());)prefix.push(row)
  const started=prefix.find(row=>row.job.kind==='import-start').after
  const dfs=[...started.modules].filter(m=>m.url in graph).sort((a,b)=>a.dfsIndex-b.dfsIndex).map(m=>m.url)
  assert.deepEqual(dfs,certificate.enter)
  assert.equal(started.cells.find(c=>c.id===binding).contents.kind,expected.state==='initialized'?'number':'uninitialized')
  assert.deepEqual(started.namespaces,[])
  const terminal=prefix.flatMap(row=>row.signals).find(s=>s.kind==='intrinsic-import-dag-settled')
  const result=work.result()
  assert.equal(terminal.status,expected.failed?'ReferenceError':'ok')
  assert.equal(result.output.value,300)
  if(expected.failed)assert.equal(terminal.origin,right)
  else assert(result.trace.some(([owner,x])=>owner===right&&x===value))
  assert.equal(work.snapshot().namespaces.length>0,expected.cache)
  assert.equal(work.snapshot().cells.find(c=>c.id===target+':latest').contents.kind,success?'number':'uninitialized')
  const n=Math.min(prefix.length,17)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix.slice(0,n)))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,port).snapshot,prefix[n-1].after)
  histories.push({witness,envelope})
}
assert.throws(()=>replayLinkedModulePrefix(histories[1].envelope,{...histories[1].witness,prefix:histories[0].witness.prefix},port),/prefix mismatch/)
console.log('4 linked SCC certificates verify DFS entry/first root, 0 versus TDZ, and publication after completion')
