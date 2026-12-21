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
const base=new URL('lexical-callable-fixtures/computed-aggregate/',dir)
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
  const mode=text.includes('Promise.race(')?'race':'allSettled'
  const projection=mode==='allSettled'?/\]\)\)\[(0|1)\]\.(status|reason|value)/.exec(text):null
  if(mode==='allSettled')assert(projection)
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
  return {mode,projection,chains,order,predicted}
}
const histories=[]
for(const [fixture,variant] of [['settled',null],['reason',null],['racefirst',null],['racefail',null],['reason','value21'],['racefail','same-loser42']]){
  const text=Object.fromEntries([entry,owner,sibling].map(n=>[n,readFileSync(new URL(fixture+'/'+n.slice(2),base),'utf8')]))
  if(variant==='value21')text[owner]=text[owner].replace('[0].reason','[1].value')
  if(variant==='same-loser42')text[owner]=text[owner].replace('throw 43','throw 42')
  const r=sourceChain(text[owner])
  const terminal=r.predicted.at(-1).settled
  const selected=r.projection&&terminal.payload[Number(r.projection[1])][r.projection[2]]
  const value=r.projection ? (r.projection[2]==='status'?selected==='fulfilled':selected):terminal.payload
  const reader={...port,exportRead:{...port.exportRead,type:typeof value}}
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(text,entry,{asyncDag:'computed-aggregate-dag'}))
  const m=createLinkedModuleStepper(envelope,reader),rows=[]
  for(let step;(step=m.step());)rows.push(step)
  const arrivals=rows.filter(s=>s.job.kind==='computed-aggregate-input')
  assert.deepEqual(arrivals.map(s=>s.job.inputIndex),r.order)
  for(const [index,e] of arrivals.entries()){
    const actual=e.after.records.find(x=>x.id===owner).computedAggregate
    const expected=r.predicted[index]
    assert.deepEqual(actual,{mode:r.mode,arrived:expected.arrived,slots:expected.slots.map(s=>s&&({
      fulfilled:s.status==='fulfilled',payload:s.status==='fulfilled'?s.value:s.reason})),settled:Boolean(expected.settled)})
  }
  const resume=rows.filter(s=>s.job.kind==='resume'&&s.job.url===owner)
  assert.equal(resume.length,1)
  assert.equal(rows.indexOf(resume[0])<rows.indexOf(arrivals[1]),r.mode==='race')
  const actual=m.result()
  assert.equal(actual.output?.value??actual.rejection,value)
  if(!terminal.fulfilled)assert.equal(actual.rejectionOrigin,owner)
  const publicResult={trace:actual.trace.map(([,v])=>v),...(actual.output?{latest:actual.output.value}:{reason:actual.rejection})}
  assert.deepEqual(publicResult,native(text,fixture))
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(rows))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,reader).result,actual)
  histories.push({actual,envelope,witness,reader})
}
const [,,race,failed,settled,loser]=histories
assert.deepEqual(race.actual.trace,settled.actual.trace)
assert.equal(race.actual.output.value,settled.actual.output.value)
assert.deepEqual(failed.actual,loser.actual)
for(const [a,b] of [[race,settled],[failed,loser]])
  assert.throws(()=>replayLinkedModulePrefix(b.envelope,{...b.witness,prefix:a.witness.prefix},b.reader),/prefix mismatch/)
console.log('6 computed policy/Node cases; equal public trace but distinct race/allSettled frontier; loser cannot republish')
