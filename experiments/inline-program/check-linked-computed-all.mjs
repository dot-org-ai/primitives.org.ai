import {indexedRelation} from './check-promise-all-indexed-source.mjs'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'

const id=n=>'./'+n+'.mjs',entry=id('entry'),owner=id('owner'),sibling=id('sibling')
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/computed-all/',dir)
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
  const inputs=[...text.matchAll(/Promise.resolve\((\d+)\)([\s\S]*?)(?=Promise.resolve|\]\)\)\[)/g)]
  assert.equal(inputs.length,2)
  const slot=Number(/\]\)\)\[(0|1)\];/.exec(text)[1])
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
  const predicted=indexedRelation(order.map(i=>[i,chains[i].kind]),chains.map(c=>c.value))
  return {slot,chains,order,predicted}
}
const histories=[]
for(const [mode,change] of [['left',null],['right',null],['rejection',null],['rejection','equal-reason'],['rejection','changed-loser-effect']]){
  const text=Object.fromEntries([entry,owner,sibling].map(n=>[n,readFileSync(new URL(mode+'/'+n.slice(2),base),'utf8')]))
  if(change==='equal-reason')text[owner]=text[owner].replace('throw 43','throw 42')
  if(change==='changed-loser-effect')text[owner]=text[owner].replace('observe(13); throw 43','observe(17); throw 43')
  const expected=sourceChain(text[owner])
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(text,entry,{asyncDag:'computed-all-dag'}))
  const m=createLinkedModuleStepper(envelope,port),rows=[]
  for(let step;(step=m.step());)rows.push(step)
  const arrivals=rows.filter(r=>r.job.kind==='computed-all-input')
  assert.deepEqual(arrivals.map(r=>r.job.inputIndex),expected.order)
  for(const [offset,arrival] of arrivals.entries()){
    const seen=expected.order.slice(0,offset+1), aggregate=arrival.after.records.find(r=>r.id===owner).computedAll
    assert.deepEqual(aggregate.arrived,seen)
    assert.deepEqual(aggregate.slots,expected.chains.map((r,i)=>seen.includes(i)?{fulfilled:r.kind==='fulfill',payload:r.value}:null))
    assert.equal(aggregate.settled,Boolean(expected.predicted[offset].settled))
  }
  const continuation=rows.filter(r=>r.job.kind==='resume'&&r.job.url===owner)
  assert.equal(continuation.length,1)
  const actual=m.result(),term=expected.predicted.at(-1).settled
  if(term.kind==='reject'){
    assert.equal(actual.rejection,term.value)
    assert.equal(actual.rejectionOrigin,owner)
    assert.equal(actual.output,undefined)
    const lateEffect=rows.find(r=>r.signals.some(s=>s.module===owner&&s.kind==='observe'&&s.value.value===expected.chains[0].effects.at(-1)))
    assert(lateEffect&&rows.indexOf(lateEffect)>rows.indexOf(arrivals[0]))
  }else assert.equal(actual.output.value,term.value[expected.slot])
  const publicResult={trace:actual.trace.map(([,v])=>v),...(actual.output?{latest:actual.output.value}:{reason:actual.rejection})}
  assert.deepEqual(publicResult,native(text,mode))
  assert.throws(()=>createLinkedModuleStepper(envelope,{fixtureReplies:[]}),/does not admit fixture replies/)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(rows))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,port).result,actual)
  histories.push({actual,envelope,witness})
}
const [,,original,equalReason,changedEffect]=histories
assert.deepEqual(original.actual,equalReason.actual)
assert.equal(original.actual.rejection,changedEffect.actual.rejection)
for(const variation of [equalReason,changedEffect])
  assert.throws(()=>replayLinkedModulePrefix(variation.envelope,{...variation.witness,prefix:original.witness.prefix},port),/prefix mismatch/)
console.log('5 linked/native indexed Promise.all certificates; loser reason/effects hidden from winner but visible in independent replay')
