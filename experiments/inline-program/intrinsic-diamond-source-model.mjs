// Independent source-side lifecycle model: static acyclic graph, FIFO jobs with per-owner
// disjoint sequences, single terminal status per owner. No portable artifacts or target
// evaluator imports. Inputs are authored source-effect tapes, not auto-generated certificates.
export function modelIntrinsicDiamond(entry, graph) {
  const order=[], seen=new Set(), visiting=new Set()
  function walk(id) {
    if(visiting.has(id)) throw Error('cycle')
    if(seen.has(id)) return
    if(!Object.hasOwn(graph,id)) throw Error('missing request')
    visiting.add(id)
    for(const d of graph[id].requests) walk(d)
    visiting.delete(id)
    seen.add(id)
    order.push(id)
  }
  walk(entry)
  if(order.length!==Object.keys(graph).length) throw Error('unreachable node')
  const st=Object.fromEntries(order.map(id=>[id,{pending:graph[id].requests.length,next:0,status:'blocked'}]))
  const parents=Object.fromEntries(order.map(id=>[id,order.filter(p=>graph[p].requests.includes(id))]))
  const ready=[], trace=[], settled=[], frames=[]
  function open(id) {
    if(st[id].status!=='blocked'||st[id].pending!==0) return
    st[id].status='ready'
    if(graph[id].before!==undefined) trace.push(graph[id].before)
    if(graph[id].jobs.length) ready.push(id)
    else complete(id)
  }
  function complete(id) {
    const profile=graph[id]
    st[id].status='ok'
    if(profile.after!==undefined) trace.push(profile.after)
    for(const p of parents[id]) if(st[p].status==='blocked') {
      st[p].pending--
      open(p)
    }
  }
  function fail(id,reason,origin) {
    if(st[id].status==='failed') return
    st[id].status='failed'
    st[id].failure={reason,origin}
    for(const p of parents[id]) fail(p,reason,origin)
  }
  for(const id of order) open(id)
  const initialReady=[...ready]
  while(ready.length) {
    const id=ready.shift(), s=st[id], profile=graph[id]
    if(s.status==='failed') continue
    const job=profile.jobs[s.next++]
    if(job!==undefined) ready.push(id)
    else if(profile.reason!==undefined) {
      settled.push(id)
      fail(id,profile.reason,id)
    } else {
      settled.push(id)
      complete(id)
    }
    frames.push({id,job:job??'settle',ready:[...ready],state:structuredClone(st)})
  }
  return {initialReady,trace,settled,frames,state:st}
}
