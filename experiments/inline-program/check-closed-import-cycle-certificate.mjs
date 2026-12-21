import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

const local=/^\.\/[a-z][a-z-]*\.mjs$/
function orderedRequests(text){
  return text.split('\n').flatMap(line=>{
    const trimmed=line.trim()
    if(!/^import\s/.test(trimmed))return []
    const row=/^import (?:\{ ([a-z]+)(?: as ([a-z]+))? \} from )?'(\.\/[a-z][a-z-]*\.mjs)';?$/.exec(trimmed)
    assert(row,'outside exact ordered static request subset')
    return [[row[3],row[1]??null,row[2]??row[1]??null]]
  })
}
// Evidence for one closed two-node cycle with permitted acyclic surrounding modules, no target scheduler imports. The
// importer selecting a root is external; the verifier consumes static requests.
export function cycleRequestCertificate(sources,entry){
  const records=Object.keys(sources)
  assert((records.length===2||records.length===4)&&Object.hasOwn(sources,entry))
  const seen=new Set(),active=new Set(),edges=[],enter=[],exit=[]
  function visit(id){
    seen.add(id);active.add(id);enter.push(id)
    for(const [i,[to,exported,alias]] of orderedRequests(sources[id]).entries()){
      assert(local.test(to)&&Object.hasOwn(sources,to),'edge leaves fixture')
      const disposition=active.has(to)?'back':seen.has(to)?'visited':'visit'
      edges.push({from:id,i,to,exported,alias,disposition})
      if(disposition==='visit')visit(to)
    }
    active.delete(id);exit.push(id)
  }
  visit(entry)
  assert.equal(enter.length,records.length)
  const backs=edges.filter(e=>e.disposition==='back')
  assert.equal(backs.length,1)
  const [{from,to:root}]=backs
  assert(edges.some(e=>e.from===root&&e.to===from&&e.disposition==='visit'))
  return {entry,root,enter,exit,edges}
}
export function checkCycleCertificate(sources,entry,supplied){
  assert.deepEqual(supplied,cycleRequestCertificate(sources,entry))
}
// One live lexical cell, one reader: no await/control/proxy semantics here.
// Event order is explicit; this deliberately cannot infer readiness from a
// successful import, or infer successful cache publication from cell existence.
export function bindingPublication(events){
  let state='uninitialized',value,failed=false,done=false,cache=false
  const observations=[]
  for(const [event,payload] of events){
    if(failed)assert.equal(event,'caught','only caller catch is reachable after failure')
    switch(event){
      case 'init': assert.equal(state,'uninitialized'); state='initialized';value=payload;break
      case 'read':
        if(state==='uninitialized'){failed=true;observations.push('ReferenceError')}
        else observations.push(value)
        break
      case 'done': assert(!done);done=true;break
      case 'namespace': assert(done&&!cache);cache=true;break
      case 'caught': assert(failed);break
      default: assert.fail('unknown observed event')
    }
  }
  return {state,value,failed,cache,observations}
}
if(process.argv[1]?.endsWith('/check-closed-import-cycle-certificate.mjs')){
  const left='./left.mjs',right='./right.mjs'
  let native=0
  for(const value of [0,9]){
  const fixture={[left]:`import './right.mjs';\nexport const value = ${value};`,[right]:"import { value as seen } from './left.mjs';\ncycleEffect(seen);"}

  for(const entry of [left,right]){
    const c=cycleRequestCertificate(fixture,entry)
    checkCycleCertificate(fixture,entry,c)
    assert.throws(()=>checkCycleCertificate(fixture,entry===left?right:left,c))
    const removed={...c,edges:c.edges.slice(0,-1)}
    assert.throws(()=>checkCycleCertificate(fixture,entry,removed))
    assert.throws(()=>checkCycleCertificate({...fixture,[right]:fixture[right].replace(' as seen',' as other')},entry,c))
    const dir=mkdtempSync(join(tmpdir(),'authored-cycle-root-')), observed=[]
    try{
      for(const [id,source] of Object.entries(fixture))writeFileSync(join(dir,id),source)
      globalThis.cycleEffect=n=>observed.push(n)
      const url=pathToFileURL(join(dir,entry))
      const [first]=await Promise.allSettled([import(url)])
      const [again]=await Promise.allSettled([import(url)])
      const fails=entry===left
      const outcome=bindingPublication(fails?[['read'],['caught']]:
        [['init',value],['read'],['done'],['namespace']])
      assert.equal(first.status,again.status)
      assert.equal(first.status,fails?'rejected':'fulfilled')
      if(fails){
        assert(first.reason instanceof ReferenceError)
        assert.equal(first.reason,again.reason)
        assert.deepEqual(observed,[])
      }else{
        assert.equal(first.value,again.value)
        assert.deepEqual(observed,outcome.observations)
      }
      native++
    }finally{delete globalThis.cycleEffect;rmSync(dir,{recursive:true,force:true})}
  }

  }
  assert.deepEqual(bindingPublication([['read'],['caught']]),{state:'uninitialized',value:undefined,failed:true,cache:false,observations:['ReferenceError']})
  assert.deepEqual(bindingPublication([['init',9],['read'],['done'],['namespace']]),{state:'initialized',value:9,failed:false,cache:true,observations:[9]})
  assert.throws(()=>bindingPublication([['init',9],['namespace'],['done']]))
  assert.throws(()=>bindingPublication([['read'],['namespace']]))
  console.log(native+' authored native cycle cases, 12 structural refusals; TDZ/publication phases checked separately')
}
