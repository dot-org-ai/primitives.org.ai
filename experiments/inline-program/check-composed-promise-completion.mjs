import assert from 'node:assert/strict'

const flavors=['executor','bare','await']
const terminal=(tag,value)=>({tag,value})
// Scoped observation relation: an observer sees the caller return type/value
// and actual effect events; recipe identity and raw owner are not its evidence.
export function completionProjection(flavor,outcome,increment=0){
  assert(flavors.includes(flavor))
  return flavor==='await'&&outcome.tag==='throw'?terminal('return',outcome.value+increment):outcome
}
const actions=[
  ['get','callable'],['get','throw',0],['get','throw',42],
  ['body'],['resolve',0],['resolve',42],['reject',0],['reject',42],['reject',52],
  ['throw',0],['throw',42],['observe'],['end'],['resume'],['publish'],
]
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const fail=()=>{throw new Error('illegal selected Completion edge')}
function initial(flavor){
  return {flavor,phase:flavor==='executor'?'body':'lookup',latch:null,returned:null,scopedCatch:flavor==='await',stopped:false}
}
function next(input,[op,arg,value]){
  const s=structuredClone(input)
  switch(s.phase){
    case 'lookup':
      if(op!=='get')fail()
      if(arg==='callable'){s.phase='queued';break}
      s.latch=terminal('throw',value)
      s.phase=s.scopedCatch?'inner-resume':'caller'
      if(!s.scopedCatch)s.returned=s.latch
      break
    case 'queued':
      if(op!=='body')fail()
      s.phase='body';break
    case 'body':
      if(op==='end'){
        if(!s.latch)fail()
        s.phase=s.scopedCatch?'inner-resume':'caller'
        if(!s.scopedCatch)s.returned=s.latch
        break
      }
      if(s.stopped||!['resolve','reject','throw','observe'].includes(op))fail()
      if(op!=='observe'&&!s.latch)s.latch=terminal(op==='resolve'?'return':'throw',arg)
      if(op==='throw')s.stopped=true
      break
    case 'inner-resume':
      if(op!=='resume')fail()
      s.returned=completionProjection(s.flavor,s.latch,1)
      s.scopedCatch=false;s.phase='caller';break
    case 'caller':
      if(op!=='publish')fail()
      s.phase='published';break
    default: fail()
  }
  return s
}
// Independent phase/eligibility predicate. No reliance on value-based search
// for a matching legal trace and no calls into target/source compiler.
function eligible(s,[op]){
  if(s.phase==='lookup')return op==='get'
  if(s.phase==='queued')return op==='body'
  if(s.phase==='body')return op==='end'?Boolean(s.latch):!s.stopped&&['resolve','reject','throw','observe'].includes(op)
  if(s.phase==='inner-resume')return op==='resume'
  return s.phase==='caller'&&op==='publish'
}
function invariant(s){
  if(['lookup','queued','body','inner-resume'].includes(s.phase))assert.equal(s.returned,null)
  if(['inner-resume','caller','published'].includes(s.phase))assert(s.latch)
  assert.equal(s.scopedCatch,s.flavor==='await'&&['lookup','queued','body','inner-resume'].includes(s.phase))
  if(['caller','published'].includes(s.phase))assert.deepEqual(s.returned,completionProjection(s.flavor,s.latch,1))
}
export function certificate(flavor,events){
  let s=initial(flavor)
  return events.map(event=>({event,post:s=next(s,event)}))
}
export function checkCertificate(flavor,tape){
  let s=initial(flavor)
  for(const {event,post} of tape){
    assert(actions.some(a=>eq(a,event))&&eligible(s,event))
    s=next(s,event)
    invariant(s);assert.deepEqual(post,s)
  }
  return s
}
if(process.argv[1]?.endsWith('/check-composed-promise-completion.mjs')){
  const reached=new Set(), pending=flavors.map(flavor=>[initial(flavor),[]])
  let edges=0, denied=0
  while(pending.length){
    const [before,tape]=pending.pop()
    const key=JSON.stringify(before)
    if(reached.has(key))continue
    reached.add(key)
    assert.deepEqual(checkCertificate(before.flavor,tape),before)
    for(const event of actions){
      if(!eligible(before,event)){assert.throws(()=>next(before,event),/illegal selected Completion edge/);denied++;continue}
      const post=next(before,event)
      invariant(post)
      // Absorption, except the first callback or synchronous throw assigns it.
      if(before.latch)assert.deepEqual(post.latch,before.latch)
      pending.push([post,[...tape,{event,post}]]);edges++
    }
  }
  const execute=certificate('executor',[['resolve',42],['reject',0],['observe'],['end'],['publish']])
  const bare=certificate('bare',[['get','callable'],['body'],['resolve',42],['end'],['publish']])
  const got=certificate('await',[['get','throw',42],['resume'],['publish']])
  const called=certificate('await',[['get','callable'],['body'],['reject',42],['reject',52],['end'],['resume'],['publish']])
  assert.deepEqual(execute.at(-1).post.returned,bare.at(-1).post.returned)
  assert.deepEqual(got.at(-1).post,called.at(-1).post)
  assert.throws(()=>checkCertificate('executor',bare))
  const bad=structuredClone(called);bad[3].post.returned=bad.at(-1).post.returned
  assert.throws(()=>checkCertificate('await',bad))
  const premature=structuredClone(got);premature[0].post.scopedCatch=false
  assert.throws(()=>checkCertificate('await',premature))
  const override=structuredClone(execute);override[1].post.latch=terminal('throw',0)
  assert.throws(()=>checkCertificate('executor',override))
  console.log(JSON.stringify({states:reached.size,edges,denied,negativeCertificates:4}))
}
