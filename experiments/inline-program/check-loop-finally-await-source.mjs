import assert from 'node:assert/strict'

// Finite source-only completion relation: the selected control is pending
// through cleanup. A normal cleanup is transparent; abrupt replaces it.
export function completionAfterCleanup(pending,cleanup){
  return cleanup.kind==='normal'?pending:cleanup
}
const raw=kind=>({kind,...(kind==='throw'?{reason:42}:{})})
export function expectedLoop(pendingKind,cleanupKind,skip=false){
  const effects=[], visits=[]
  for(const item of [5,8]){
    effects.push(['read',item])
    if(skip&&item===5)break
    const pending=item===5?raw(pendingKind):raw('break')
    const cleanup=item===5?{kind:cleanupKind,...(cleanupKind==='throw'?{reason:43}:{})}:raw('normal')
    effects.push(['cleanup-before',item],['park',item],['cleanup-after',item])
    visits.push(item)
    const outcome=completionAfterCleanup(pending,cleanup)
    if(outcome.kind==='throw')return {effects,visits,rejection:outcome.reason}
    if(outcome.kind==='break')break
    if(outcome.kind==='normal')effects.push(['fallthrough',item])
  }
  effects.push(['publish',17])
  return {effects,visits,output:17}
}
async function run(pendingKind,cleanupKind,skip=false){
  const effects=[],visits=[]
  try {
    for(const item of [5,8]){
      effects.push(['read',item])
      if(skip&&item===5)break
      try {
        if(item===8||pendingKind==='break')break
        if(pendingKind==='continue')continue
        if(pendingKind==='throw')throw 42
      } finally {
        effects.push(['cleanup-before',item])
        const then=Promise.resolve().then(()=>effects.push(['park',item]))
        await then
        visits.push(item)
        effects.push(['cleanup-after',item])
        if(item===5&&cleanupKind==='throw')throw 43
        if(item===5&&cleanupKind==='break')break
        if(item===5&&cleanupKind==='continue')continue
      }
      effects.push(['fallthrough',item])
    }
    effects.push(['publish',17])
    return {effects,visits,output:17}
  }catch(rejection){return {effects,visits,rejection}}
}
if(process.argv[1]?.endsWith('/check-loop-finally-await-source.mjs')){
  for(const pending of ['normal','continue','break','throw'])for(const cleanup of ['normal','continue','break','throw']){
    assert.deepEqual(await run(pending,cleanup),expectedLoop(pending,cleanup))
  }
  assert.deepEqual(await run('throw','throw',true),expectedLoop('throw','throw',true))
  const bb=expectedLoop('continue','break'),cc=expectedLoop('break','continue')
  assert.equal(bb.output,cc.output)
  assert.notDeepEqual(bb.visits,cc.visits)
  assert.equal(expectedLoop('throw','throw').rejection,43)
  assert.equal(expectedLoop('throw','normal').rejection,42)
  console.log('17 native declared completion paths: exact cleanup visits, preserve or override, no unvisited cleanup')
}
