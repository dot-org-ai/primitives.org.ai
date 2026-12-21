import {projectPolicy} from './check-indexed-promise-policies-source.mjs'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'

const id=n=>'./'+n+'.mjs',entry=id('entry'),owner=id('owner'),sibling=id('sibling')
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/computed-any/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
function native(source,expectedMode){
  const temp=mkdtempSync(join(tmpdir(),'owned-thenable-native-proof-'))
  try{
    mkdirSync(join(temp,expectedMode))
    for(const [name,text] of Object.entries(source))writeFileSync(join(temp,expectedMode,name),text)
    writeFileSync(join(temp,'native.mjs'),readFileSync(new URL('native.mjs',base),'utf8'))
    return JSON.parse(execFileSync('node',['--max-old-space-size=32',join(temp,'native.mjs'),expectedMode],
      {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
  }finally{rmSync(temp,{recursive:true,force:true})}
}
function sourceChain(text){
  const inputs=[...text.matchAll(/Promise.resolve\((\d+)\)([\s\S]*?)(?=Promise.resolve|\]\))/g)]
  assert.equal(inputs.length,2)
  const mode='any'
  const projection=/\.catch\(error => error\.errors\[(0|1)\]\)/.exec(text)
  const brand=text.includes('error.name === "AggregateError"')
  const chains=inputs.map(([,initial,body])=>{
    let value=+initial, kind='fulfill'
    const effects=[]
    for(const [,effect,increment,abrupt] of body.matchAll(/observe\((\d+)\); (?:return v \+ (\d+)|throw (\d+));/g)){
      effects.push(+effect)
      if(abrupt!==undefined){kind='reject';value=+abrupt;break}
      value+=+increment
    }
    assert(effects.length>0)
    return {kind,value,effects}
  })
  // In this exact domain every stage emits one callback in FIFO layers:
  // no adoption, thenable, nested handler, or host receipt.
  assert.notEqual(chains[0].effects.length,chains[1].effects.length)
  const order=[0,1].sort((a,b)=>chains[a].effects.length-chains[b].effects.length)
  const predicted=projectPolicy(mode,order.map(i=>[i,chains[i].kind==='fulfill'?'fulfilled':'rejected']),chains.map(c=>c.value))
  return {mode,projection,brand,chains,order,predicted}
}
const histories=[]
for(const [fixture,change] of [['recover',null],['orderedleft',null],['orderedright',null],['brand',null],['brand','hidden-zero'],['orderedleft','reason-zero']]){
  const text=Object.fromEntries([entry,owner,sibling].map(n=>[n,readFileSync(new URL(fixture+'/'+n.slice(2),base),'utf8')]))
  if(change)text[owner]=text[owner].replace('throw 43','throw 0')
  const r=sourceChain(text[owner]), settled=r.predicted.at(-1).settled
  const value=settled.fulfilled?settled.payload:r.brand?true:settled.payload.errors[Number(r.projection[1])]
  const reader={...port,exportRead:{...port.exportRead,type:typeof value}}
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(text,entry,{asyncDag:'computed-aggregate-dag'}))
  const m=createLinkedModuleStepper(envelope,reader),rows=[]
  for(let step;(step=m.step());)rows.push(step)
  const arrivals=rows.filter(s=>s.job.kind==='computed-aggregate-input')
  assert.deepEqual(arrivals.map(s=>s.job.inputIndex),r.order)
  for(const [index,e] of arrivals.entries()){
    const actual=e.after.records.find(x=>x.id===owner).computedAggregate
    const expected=r.predicted[index]
    assert.deepEqual(actual,{mode:'any',arrived:expected.arrived,slots:expected.slots.map(s=>s&&({
      fulfilled:s.status==='fulfilled',payload:s.status==='fulfilled'?s.value:s.reason})),settled:Boolean(expected.settled)})
  }
  const ownerCell=s=>s.cells.find(c=>c.id===owner+':result').contents
  assert.equal(ownerCell(arrivals[0].after).kind,'uninitialized')
  const catches=rows.filter(r=>r.job.kind==='computed-any-catch')
  assert.equal(catches.length,Number(!settled.fulfilled))
  if(catches.length){
    const [caught]=catches
    assert(!Object.hasOwn(caught.job,'payload'))
    assert.equal(ownerCell(caught.after).kind,'uninitialized')
    assert.equal(caught.after.queue[0].scalar,value)
    for(const replacement of ['error','error.errors','error.name === "Error"']){
      const bad={...text,[owner]:text[owner].replace(/error => [^\n]+\)/,'error => '+replacement+')')}
      assert.notEqual(bad[owner],text[owner])
      assert.throws(()=>compileStaticGraph(bad,entry,{asyncDag:'computed-aggregate-dag'}),/Expected owned AggregateError scalar reason or name check/)
    }
  }
  const actual=m.result()
  assert.equal(actual.output.value,value)
  const publicResult={trace:actual.trace.map(([,v])=>v),latest:value}
  assert.deepEqual(publicResult,native(text,fixture))
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(rows))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,reader).result,actual)
  histories.push({actual,envelope,witness,reader})
}
const [,,,a,b]=histories
assert.deepEqual(a.actual,b.actual)
assert.throws(()=>replayLinkedModulePrefix(b.envelope,{...b.witness,prefix:a.witness.prefix},b.reader),/prefix mismatch/)
console.log('6 actual Promise.any source/native/target routes; same brand but distinct private reasons and replay')
