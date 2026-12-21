import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {queueOutcomes,directQueueControls} from './check-queued-direct-async-source.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const src=readFileSync(new URL('lexical-callable-fixtures/owned-record/async-generator-direct/entry.mjs',dir),'utf8')
const entry='./entry.mjs', read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const tag=v=>v===undefined?{kind:'undefined'}:{kind:v===null?'null':typeof v,value:v}
const firstMove=src.replace('observe(1);\nconst yielded','const yielded').replace('const first = generator.next(90);','observe(1);\nconst first = generator.next(90);')
assert.notEqual(firstMove,src)
const runs=[]
for(const [text,final] of [[src,23],[firstMove,23],[src.replace('generator.return(23)','generator.return(7)'),7]]){
  const e=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'owned-async-generator-direct'}))
  const model=queueOutcomes(['next','return','next'],final)
  const m=createLinkedModuleStepper(e,read),prefix=[]
  for(let r;(r=m.step());)prefix.push(r)
  const result=m.result(),sig=prefix.flatMap(r=>r.signals)
  assert.deepEqual(prefix[0].signals.filter(x=>x.reaction==='queued').map(s=>[s.request,s.depth]),
    model.settlements.map((x,i)=>[x.method,i+1]))
  assert(!prefix[0].signals.some(s=>s.kind==='owned-queued-async-settled'))
  const labels=['first','close','last']
  const expected=model.settlements.map((r,i)=>[entry+':'+labels[i],r.done,tag(r.value)])
  const select=kind=>sig.filter(x=>x.kind===kind).map(x=>[x.ticket,x.done,x.value])
  assert.deepEqual(select('owned-queued-async-settled'),expected)
  assert.deepEqual(select('owned-queued-async-delivered'),expected)
  assert.deepEqual(prefix.filter(r=>r.job.kind==='owned-queued-async-consumer').map(r=>r.job.ticket),labels.map(x=>entry+':'+x))
  const turns=prefix.filter(r=>r.job.kind==='owned-queued-async-turn')
  assert.deepEqual(turns.map(x=>x.job.reaction),['intrinsic','yield','return-await'])
  assert.deepEqual(turns.at(-1).signals.filter(s=>s.kind==='owned-queued-async-settled').map(s=>s.ticket),labels.slice(1).map(x=>entry+':'+x))
  assert.deepEqual(result.trace.map(([,v])=>v),[1,10,11,12,4,false,4,13,final,true,14,{kind:'undefined'},true,50,15])
  assert.equal(result.output.value,final)
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,read).result,result)
  runs.push({result,witness})
}
assert.deepEqual(runs[0].result,runs[1].result)
assert.throws(()=>replayLinkedModulePrefix(runs[1].witness.envelope,{...runs[1].witness,prefix:runs[0].witness.prefix},read),/prefix mismatch/)
console.log('3 direct linked FIFO histories and '+await directQueueControls()+' independent native queue controls')
