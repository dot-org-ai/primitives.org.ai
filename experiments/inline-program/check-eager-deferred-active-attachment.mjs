import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {checkCertificate,tape as expectedTape} from './check-neutral-frontier-certificate.mjs'

const id=n=>'./'+n+'.mjs'
const [entry,eager,requester,target,relay,leaf]=['entry','eager','requester','target','relay','leaf'].map(id)
// Small ordered source grammar independently reads dependency/caller edges;
// scheduling steps are observations, not produced by the portable reducer here.
function staticRequests(source){
  return [...source.matchAll(/^import \{ [^{}]+ \} from '(\.\/[a-z]+\.mjs)';$/gm)].map(m=>m[1])
}
function sourceReadiness(sources){
  assert.deepEqual(staticRequests(sources[entry]),[requester,eager])
  for(const [a,b] of [[eager,relay],[target,relay],[relay,leaf]])assert.deepEqual(staticRequests(sources[a]),[b])
  for(const a of [requester,leaf])assert.deepEqual(staticRequests(sources[a]),[])
  for(const a of [requester,entry])assert.deepEqual([...sources[a].matchAll(/await import\('(\.\/[a-z]+\.mjs)'\)/g)].map(m=>m[1]),[target])
  return {firstLeaf:leaf,firstParent:[relay,eager],lateParent:[relay,target]}
}

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const base=new URL('dynamic-esm-fixtures/eager-deferred/',dir), histories=[]
for(const [fixture,change] of [['success',false],['success',true],['failure',false]]){
  const source=Object.fromEntries([entry,eager,requester,target,relay,leaf].map(n=>
    [n,readFileSync(new URL(fixture+'/'+n.slice(2),base),'utf8')]))
  if(change)source[leaf]=source[leaf].replace('value = 8','value = 0')
  const expected=sourceReadiness(source)
  const es=lowerLinkedModuleEnvelope(compileStaticGraph(source,entry,{dynamic:'eager-deferred-intrinsic'}))
  const m=createLinkedModuleStepper(es,port), rows=[]
  for(let r;(r=m.step());)rows.push(r)
  const pos=rows.findIndex(r=>r.job.kind==='import-start'&&r.job.url===target)
  const phase=(s,u)=>s.modules.find(m=>m.url===u).status
  const cell=(s,k)=>s.cells.find(c=>c.id===k).contents
  const attach=rows[pos], active=rows[pos-1].after
  assert.equal(phase(active,expected.firstLeaf),'intrinsic-import-await')
  assert.equal(phase(active,eager),'waiting')
  assert.equal(phase(active,target),'unstarted')
  assert.equal(phase(attach.after,expected.firstLeaf),'intrinsic-import-await')
  assert.equal(phase(attach.after,target),'waiting')
  assert.deepEqual(attach.after.namespaces,[])
  for(const s of [active,attach.after]){
    assert.equal(cell(s,eager+':visible').kind,'uninitialized')
    assert.equal(cell(s,target+':value').kind,'uninitialized')
  }
  const transitions=rows.map(r=>r.signals.filter(s=>s.kind==='intrinsic-import-dag-step').flatMap(s=>s.transitions))
  const owns=(i,[d,p])=>transitions[i].some(row=>row[0]==='parent'&&row[1]===d&&row[2]===p)
  assert(transitions.slice(0,pos).some((_,i)=>owns(i,expected.firstParent)))
  assert(!transitions.slice(0,pos).some((_,i)=>owns(i,expected.lateParent)))
  assert(owns(pos,expected.lateParent))
  if(process.argv.includes('--frontier')){
    // Relate only observable causal cuts. Coalesce handler microsteps and
    // synchronous parent execution; do not pretend the queues share an ABI.
    const failed=fixture==='failure'
    const modeled=expectedTape([['attach','eager'],['attach','deferred'],...(failed?
      [['throw','leaf',42]]:[['finish','leaf'],['finish','relay'],['finish','eager'],['finish','deferred']])])
    const names={leaf,relay,eager,deferred:target}
    const check=(actual,abstract)=>{
      for(const [name,u] of Object.entries(names)){
        const c=u+':'+(name==='eager'?'visible':'value')
        assert.equal(cell(actual,c).kind==='number',abstract.stages[name].cell)
      }
    }
    check(active,modeled[0].after)
    check(attach.after,modeled[1].after)
    if(!failed){
      const releaseRelay=rows[transitions.findIndex(ts=>ts.some(t=>t[0]==='release'&&t[1]===relay))]
      assert(releaseRelay)
      check(releaseRelay.after,modeled[2].after)
      const releaseParents=transitions.find(ts=>ts.some(t=>t[0]==='release'&&t[1]===eager))
      assert.deepEqual(releaseParents.filter(t=>t[0]==='release').map(t=>t[1]),modeled[3].after.frontier.map(k=>names[k]))
    }else{
      const rejects=transitions.flat().filter(t=>t[0]==='reject').map(t=>t[1])
      const rejected=Object.entries(modeled.at(-1).after.stages).filter(([,s])=>s.phase==='failure').map(([k])=>names[k])
      assert.deepEqual(rejects,rejected)
    }
    check(m.snapshot(),checkCertificate(modeled))
  }
  const result=m.result()
  assert.equal(result.trace.filter(([name])=>name===leaf).length,1)
  const terminal=rows.flatMap(r=>r.signals).filter(s=>s.kind==='intrinsic-import-dag-settled')
  assert.deepEqual(new Set(terminal.map(s=>s.module)),new Set([eager,target]))
  assert(terminal.every(s=>s.status===(fixture==='failure'?'PromiseRejection':'ok')))
  if(fixture==='failure'){
    assert(terminal.every(s=>s.origin===leaf&&s.value===42))
    assert.equal(result.output,undefined)
    assert.deepEqual(m.snapshot().namespaces,[])
  }else{
    assert.equal(result.output.value,50)
    assert.equal(cell(m.snapshot(),target+':value').value,change?0:8)
    assert(result.trace.some(([,value])=>value===true))
  }
  assert.throws(()=>createLinkedModuleStepper(es,{...port,fixtureReply:{module:leaf,fulfilled:true}}),/Invalid export read descriptor/)
  const n=Math.min(17,rows.length),witness={format:linkedReplayWitnessFormat,envelope:es,prefix:JSON.parse(JSON.stringify(rows.slice(0,n)))}
  assert.deepEqual(replayLinkedModulePrefix(es,witness,port).snapshot,rows[n-1].after)
  histories.push({es,witness})
}
assert.throws(()=>replayLinkedModulePrefix(histories[1].es,{...histories[1].witness,prefix:histories[0].witness.prefix},port),/prefix mismatch/)
console.log('3 actual eager/deferred readiness projections: late parent joins pending shared evaluation; not a cache-hit inference')
