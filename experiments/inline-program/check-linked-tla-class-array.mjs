import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {checkTlaClassCertificate,generateTlaClassTape} from './check-tla-class-array-source.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/class-array-intrinsic-composition/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,describeLinkedModuleCapability,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const entry='./entry.mjs',state='./state.mjs'
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const histories=[]
for(const [name,alt] of [['success',false],['success',true],['failure',false]]){
  const input=Object.fromEntries([entry,state].map(id=>[id,readFileSync(new URL(name+'/emitted/'+id.slice(2),base),'utf8')]))
  if(alt)input[state]=input[state].replace('Promise.resolve(7)','Promise.resolve(0)')
  const provider=input[state], failed=provider.includes('Promise.reject(')
  const awaited=Number(/Promise\.(?:resolve|reject)\((\d+)\)/.exec(provider)[1])
  const cellValue=Number(/export const ready = (\d+)/.exec(provider)[1])
  const ctorValue=Number(/new Point\((\d+)\)/.exec(input[entry])[1])
  const e=lowerLinkedModuleEnvelope(compileStaticGraph(input,entry,{ownedRecords:'class-array-intrinsic-composition'}))
  const d=describeLinkedModuleCapability(e)
  assert.deepEqual(d.ownedComposition.asyncProvider,{module:state,export:'ready',cell:state+':ready'})
  const [consumer,producer]=[entry,state].map(id=>e.modules.find(m=>m.url===id))
  assert.deepEqual(consumer.requests,[state]);assert.deepEqual(consumer.aliases,[['ready',state+':ready']])
  assert.deepEqual(producer.requests,[])
  const m=createLinkedModuleStepper(e,port),rows=[]
  for(let r;(r=m.step());)rows.push(r)
  const providerJobs=rows.flatMap(r=>r.signals.filter(s=>s.kind==='intrinsic-dependency-step').map(s=>[s.job.kind,s.job.url]))
  assert.deepEqual(providerJobs,[['start',state],['resume',state],['settle',state]])
  const cell=s=>s.cells.find(c=>c.id===state+':ready').contents
  const effects=s=>s.signals.filter(x=>['owned-constructor-bind','owned-array-allocation','owned-call'].includes(x.kind))
  assert(rows.slice(0,2).every(r=>effects(r).length===0))
  assert.equal(cell(rows[0].after).kind,'uninitialized')
  assert.deepEqual(cell(rows[1].after),failed?{kind:'uninitialized'}:{kind:'number',value:cellValue})
  assert(rows.slice(0,2).every(r=>r.after.cells.filter(c=>c.id.startsWith(entry+':')&&c.id!==entry+':pair').every(c=>c.contents.kind==='uninitialized')))
  const abstract=checkTlaClassCertificate(generateTlaClassTape([['start','source'],[failed?'reject':'settle','source',failed?awaited:cellValue],
    ...(failed?[]:[['release','source'],['consumer','consumer',null,false]])]))
  const actual=m.result()
  if(failed){
    assert.equal(actual.rejection,abstract.reason)
    assert.equal(actual.rejectionOrigin,state)
    assert.equal(actual.output,undefined)
    assert(!rows.some(r=>effects(r).length))
  }else {
    const last=rows.at(-1).signals
    assert(last.findIndex(s=>s.kind==='intrinsic-dependency-settled')<last.findIndex(s=>s.kind==='owned-constructor-bind'))
    // Fixture imports and observes ready. It does NOT pass the imported scalar
    // into Construct: constructor scalar is independently fixed.
    assert.equal(cell(rows[1].after).value,abstract.cell)
    assert.equal(actual.output.value,3*ctorValue+4)
  }
  assert.throws(()=>createLinkedModuleStepper(e,{...port,fixtureReply:{module:state,fulfilled:true}}),/Invalid export read descriptor/)
  const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',fileURLToPath(new URL('native.mjs',base)),name],
    {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
  assert.deepEqual(actual.trace.map(([,v])=>v),native.trace)
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(rows))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,port).result,actual)
  histories.push({e,witness,actual})
}
const [a,b]=histories
assert.deepEqual(a.actual,b.actual)
assert.throws(()=>replayLinkedModulePrefix(b.e,{...b.witness,prefix:a.witness.prefix},port),/prefix mismatch/)
console.log('3 exact TLA/class-array gates; independent ready-before-release; same public result, incompatible awaited payload replay')
