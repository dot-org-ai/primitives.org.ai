import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=resolve(process.argv[2],'experiments/durable-follow-up')
const load=name=>import(pathToFileURL(resolve(dir,name)))
const {lowerReferenceIntrinsicBody}=await load('static-esm-graph.mjs')
const {createSccTransitionStepper}=await load('reference-scc.mjs')
const {transitionIntrinsicPromiseJob}=await load('promise-reaction.mjs')
const read=name=>readFileSync(resolve(dir,`lexical-callable-fixtures/intrinsic-interleave/${name}.mjs`),'utf8')
// Explicit authored handler semantics, not read back from target AST/IR.
function expected(mode){
 const queue=[['left','then',0,true,2],['right','then',0,true,4]]
 const stages={
   left:[s=>[true,s+1],s=>[mode==='success',s+2,true],(s,ok)=>ok?[true,s+3]:mode==='recover'?[true,s+6]:[false,s]],
   right:[s=>[true,s+4],s=>[true,s+5]]
 }
 const seen=[],observed=[1,2],ends={}
 const next=(url,stage,ok,scalar)=>queue.push(stage+1===stages[url].length?
   [url,'resume',null,ok,scalar]:[url,'then',stage+1,ok,scalar])
 while(queue.length){
  const [url,kind,stage,ok,scalar]=queue.shift()
  seen.push([url,kind,stage===null?null:stage+1,scalar??null])
  if(kind==='then'){
   const [fulfilled,out,adopt]=stages[url][stage](scalar,ok)
   if(adopt)queue.push([url,'adopt',stage,fulfilled,out])
   else next(url,stage,fulfilled,out)
  }else if(kind==='adopt')queue.push([url,'forward',stage,ok,scalar])
  else if(kind==='forward')next(url,stage,ok,scalar)
  else if(kind==='resume'){
   if(ok)observed.push(url==='left'?11:22)
   queue.push([url,'settle',null,ok,ok?undefined:scalar])
  }else{
   ends[url]=[ok,scalar]
   if(ends.left?.[0]&&ends.right?.[0])observed.push(99)
  }
 }
 return {seen,observed,ends}
}
async function native(mode){
 const observed=[1,2]
 const l=Promise.resolve(2).then(x=>x+1).then(x=>mode==='success'?Promise.resolve(x+2):Promise.reject(x+2))
 const lf=(mode==='recover'?l.then(x=>x+3,e=>e+6):l.then(x=>x+3)).then(()=>observed.push(11))
 const rf=Promise.resolve(4).then(x=>x+4).then(x=>x+5).then(()=>observed.push(22))
 const done=await Promise.allSettled([lf,rf])
 if(done.every(r=>r.status==='fulfilled'))observed.push(99)
 return {observed,error:done[0].reason}
}
for(const mode of ['success','reject','recover']){
 let left=read('left')
 if(mode!=='success')left=left.replace('Promise.resolve(x + 2)','Promise.reject(x + 2)')
 if(mode==='recover')left=left.replace('then(x => x + 3)','then(x => x + 3, x => x + 6)')
 const records=[
  {id:'entry',requests:['left','right'],body:lowerReferenceIntrinsicBody('observe(99)')},
  {id:'left',requests:[],body:lowerReferenceIntrinsicBody(left,{adoption:true})},
  {id:'right',requests:[],body:lowerReferenceIntrinsicBody(read('right'))},
 ]
 const runner=createSccTransitionStepper('entry',records,undefined,true)
 assert.equal(runner.step().job.kind,'start')
 assert.throws(()=>runner.step({owner:'left',occurrence:1,fulfilled:true}),/not currently admissible/)
 const actual=[]
 for(let i=0;i<64;i++){const row=runner.step();if(!row)break
  actual.push([row.job.url,row.job.kind,row.job.stage??null,row.job.scalar??null])
 }
 const result=runner.result(), predicted=expected(mode), control=await native(mode)
 assert.deepEqual(actual,predicted.seen)
 assert.deepEqual(result.trace.map(([,x])=>x),predicted.observed)
 assert.deepEqual(control.observed,predicted.observed)
 assert.equal(control.error,mode==='reject'?5:undefined)
 if(mode==='reject')assert.equal(result.rejection,5)
 else assert.equal(result.status,'ok')
}
// Independently check the shared node reducer, not authority or owner admission.
for(const fulfilled of [false,true]){
 const signal={fulfilled,scalar:5}
 assert.deepEqual(transitionIntrinsicPromiseJob({kind:'adopt',...signal}),{next:'forward',...signal})
 assert.deepEqual(transitionIntrinsicPromiseJob({kind:'forward',...signal}),{next:'downstream',...signal})
}
console.log('3 exact source-lowered reference lanes match independent FIFO jobs and native observations')
