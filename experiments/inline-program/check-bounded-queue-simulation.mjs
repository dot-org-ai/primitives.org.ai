import assert from 'node:assert/strict'

// Source interpretation of syntax. No instruction, stack, or pending record.
function executeSource(s,cell,n,queue,trace=[]){
 const [kind,v,next]=s
 if(kind==='return')return output(cell===null?['invalid']:['return',cell],trace,queue)
 if(kind==='init')return cell!==null?output(['invalid'],trace,queue):executeSource(next,v,n,queue,trace)
 if(kind==='observe')return executeSource(next,cell,n,queue,[...trace,v])
 assert.equal(kind,'await')
 if(cell===null)return output(['invalid'],trace,queue)
 const [head,...tail]=queue
 if(!head||head[0]!==v||head[1]!==n)return output(['waiting',v,n],trace,queue)
 return executeSource(next,head[2],n+1,tail,trace)
}
const output=(stop,trace,unused)=>({stop,trace,unused})
const lower=s=>{
 const [kind,v,k]=s
 if(kind==='return')return [[3]]
 return [[{init:0,observe:1,await:2}[kind],v],...lower(k)]
}

// Target is a separate instruction interpreter. It creates a demand before
// inspecting the head. The demand is defined by PC plus owned ordinal.
function executeTarget(code,stack,ordinal,queue,mutant=''){
 let pc=0,consumed=0
 let held=null
 const trace=[],opStack=[...stack]
 for(let fuel=code.length*2+1;fuel>0;fuel--){
  if(held){
   const event=queue[consumed]
   const exact=event&&event[0]===held.site&&(mutant==='ignore-ordinal'||event[1]===held.ordinal)
   if(!exact)return output(['waiting',held.site,held.ordinal],trace,queue.slice(consumed))
   opStack[0]=event[2]
   consumed++;ordinal++;pc++;held=null
   continue
  }
  const [op,arg]=code[pc]
  switch(op){
   case 0:
    if(opStack.length&&mutant!=='overwrite-init')return output(['invalid'],trace,queue.slice(consumed))
    opStack[0]=arg;pc++;break
   case 1: trace.push(arg);pc++;break
   case 2:
    if(opStack.length!==1)return output(['invalid'],trace,queue.slice(consumed))
    held={site:arg,ordinal}
    // Deliberate mutant sends an observation before required delivery.
    if(mutant==='early-observe'&&code[pc+1]?.[0]===1)trace.push(code[pc+1][1])
    break
   case 3:return output(opStack.length===1?['return',opStack[0]]:['invalid'],trace,queue.slice(consumed))
   default:throw Error('Unknown modeled op')
  }
 }
 throw Error('Bounded target exceeded administrative fuel')
}
function* syntax(n){
 yield ['return']
 if(n)for(const rest of syntax(n-1))for(const kind of ['init','observe','await'])
  for(const value of [0,1])yield [kind,value,rest]
}
const replies=[]
for(const site of [0,1])for(const n of [0,1,2])for(const v of [0,1])replies.push([site,n,v])
const queues=[[],...replies.map(r=>[r]),...replies.flatMap(x=>replies.map(y=>[x,y]))]
let checks=0
const caught=new Set()
for(const source of syntax(3))for(const q of queues)for(const cell of [null,0,1])for(const ordinal of [0,1]){
 const expected=executeSource(source,cell,ordinal,q)
 const code=lower(source),stack=cell===null?[]:[cell]
 assert.deepEqual(executeTarget(code,stack,ordinal,q),expected)
 checks++
 for(const mutant of ['ignore-ordinal','overwrite-init','early-observe'])if(!caught.has(mutant)){
  try{assert.deepEqual(executeTarget(code,stack,ordinal,q,mutant),expected)}
  catch(e){if(!(e instanceof assert.AssertionError))throw e;caught.add(mutant)}
 }
}
assert.equal(caught.size,3)
assert.equal(checks,243978)
console.log(`${checks} finite source/target state pairs agree; all three mutant interpreters distinguished`)
