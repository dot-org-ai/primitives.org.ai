import assert from 'node:assert/strict'

// Closed independent source-side reaction model. Records and queues are pure
// local fixtures; no projector/reducer from the target is imported. Named
// administrative jobs below are modeled, not native-engine observations.
export function runSource({reject=false,probe=false,mutant=null}={}){
 const ready=[], observations=[], jobs=[]
 const queue=(kind,handler)=>ready.push({kind,handler})
 const flush=()=>{while(ready.length){const job=ready.shift();jobs.push(job.kind);job.handler()}}
 const promise=()=>({status:'pending',listeners:[]})
 const settle=(p,status,value)=>{
  assert.equal(p.status,'pending')
  p.status=status;p.value=value
  for(const listener of p.listeners)notify(p,listener)
  p.listeners=[]
 }
 const resolved=(x,bad=false)=>{const p=promise();settle(p,bad?'rejected':'fulfilled',x);return p}
 function notify(p,{pass,fail,child}){
  queue('reaction',()=>{
   const callback=p.status==='fulfilled'?pass:fail
   if(!callback){
    settle(child,mutant==='swallow-reject'?'fulfilled':p.status,p.value)
    return
   }
   const result=callback(p.value)
   if(result?.__promise){
    const incoming=result.__promise
    if(mutant==='inline-adopt'){settle(child,incoming.status,incoming.value);return}
    queue('adopt',()=>{
     assert.notEqual(incoming.status,'pending')
     queue('forward',()=>settle(child,incoming.status,incoming.value))
    })
   }else settle(child,'fulfilled',result)
  })
 }
 function then(p,pass,fail){
  const child=promise(),listener={pass,fail,child}
  if(p.status==='pending')p.listeners.push(listener)
  else notify(p,listener)
  return child
 }
 const first=then(resolved(1),value=>{observations.push(value);return {__promise:resolved(11,reject)}})
 const second=then(resolved(2),value=>{observations.push(value);return 22})
 const a=then(first,value=>{observations.push(value);return value},probe?undefined:error=>{observations.push(-error);return error})
 const b=then(second,value=>{observations.push(value);return value})
 if(probe){
  let pulse=0
  const next=()=>{observations.push(30+pulse++);if(pulse<4)queue('microtask',next)}
  queue('microtask',next)
 }
 flush()
 if(a.status==='rejected')observations.push(-a.value)
 assert.equal(b.status,'fulfilled')
 observations.push(99)
 return {observations,jobs,firstStatus:a.status}
}

async function native(reject=false,probe=false){
 const trace=[]
 const first=Promise.resolve(1).then(value=>{trace.push(value);return reject?Promise.reject(11):Promise.resolve(11)})
 const second=Promise.resolve(2).then(value=>{trace.push(value);return 22})
 const a=first.then(value=>{trace.push(value);return value},probe?undefined:error=>{trace.push(-error);return error})
 const b=second.then(value=>{trace.push(value);return value})
 if(probe){
  let pulse=0
  const next=()=>{trace.push(30+pulse++);if(pulse<4)queueMicrotask(next)}
  queueMicrotask(next)
 }
 const [left]=await Promise.allSettled([a,b])
 if(left.status==='rejected')trace.push(-left.reason)
 // Probe is a separate diagnostic, not an obligation that ESM waits for
 // these test-only callbacks. Its trace before 99 is frozen here.
 trace.push(99)
 return {observations:trace,firstStatus:left.status}
}

if(process.argv[1]?.endsWith('/check-sibling-promise-source-model.mjs')){
 for(const reject of [false,true])for(const probe of [false,true]){
  const {jobs,...actual}=runSource({reject,probe})
  assert.deepEqual(actual,await native(reject,probe))
  assert(jobs.includes('adopt')&&jobs.includes('forward'))
 }
 assert.deepEqual(runSource().observations,[1,2,22,11,99])
 assert.notDeepEqual(runSource({probe:true,mutant:'inline-adopt'}).observations,runSource({probe:true}).observations)
 assert.notDeepEqual(runSource({probe:true,reject:true,mutant:'swallow-reject'}).observations,runSource({probe:true,reject:true}).observations)
 console.log('4 native-observable sibling cases; 2 deliberate queue/completion mutants rejected')
}
