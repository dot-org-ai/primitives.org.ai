import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/custom-async-iterator/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const entry='./entry.mjs'
const compile=code=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:code},entry,{ownedRecords:'owned-async-iterator'}))
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
function projection(code){
  const [[,nextKind,nextRaw],[,closeKind,closeRaw]]=[...code.matchAll(/await Promise\.(resolve|reject)\((\d+)\)/g)]
  const [,stopRaw,bodyKind,bodyRaw]=/if \(item === (\d+)\)\s+(break|throw)(?: (\d+))?/.exec(code)??[]
  const queue=[], trace=[], calls=['open'], turns=[]
  let n=0, latest=0, request=0, reason, origin, output, pending
  const pulse=i=>queue.push(()=>{trace.push(i);if(i<85)pulse(i+1)})
  function call(method){
    calls.push(method)
    const id=++request
    const isNext=method==='next'
    trace.push(isNext?10+n:90)
    queue.push(()=>{
      turns.push([id,method,'method-await'])
      const rejects=isNext?nextKind==='reject':closeKind==='reject'
      if(!rejects)trace.push(isNext?20+n:91)
      queue.push(()=>{
        turns.push([id,method,'consumer'])
        if(isNext){
          if(rejects){origin='next';reason=Number(nextRaw);return}
          if(n===3){output=latest;trace.push(output);return}
          latest=++n
          trace.push(latest)
          if(n===Number(stopRaw)){pending=bodyKind;call('return')}
          else call('next')
        }else if(pending==='throw'){origin='owned-for-of';reason=Number(bodyRaw)}
        else if(rejects){origin='return';reason=Number(closeRaw)}
        else {output=latest;trace.push(output)}
      })
    })
  }
  pulse(80);call('next')
  while(queue.length)queue.shift()()
  return {trace,calls,turns,reason,origin,output}
}
const runs=[]
for(const fixture of ['break','break-reject','body-throw','next-reject','exhaust','equal']){
  const alt=fixture==='equal'
  let code=readFileSync(new URL((alt?'break-reject':fixture)+'/emitted/entry.mjs',base),'utf8')
  if(alt)code=code.replace('Promise.reject(99)','Promise.reject(42)')
  const want=projection(code), envelope=compile(code), machine=createLinkedModuleStepper(envelope,port), steps=[]
  for(let step;(step=machine.step());){
    steps.push(step)
    const frame=step.after.asyncIterator
    if(frame){assert.throws(()=>machine.result(),/still has queued/)}
    if(frame?.phase==='method-await'&&frame.method==='return')
      assert(!step.signals.some(s=>s.kind==='owned-async-iterator-close'))
  }
  const all=steps.flatMap(s=>s.signals), result=machine.result()
  assert.deepEqual(all.filter(s=>s.kind==='owned-async-iterator-call').map(s=>s.method),want.calls)
  assert.deepEqual(all.filter(s=>s.kind==='owned-async-iterator-turn').map(s=>[s.requestId,s.method,s.phase]),want.turns)
  const error=all.find(s=>s.kind==='owned-async-iterator-throw')?.completion
  assert.equal(error?.origin.phase??error?.origin.kind,want.origin)
  assert.deepEqual(result.trace.map(([,value])=>value),want.trace)
  assert.equal(result.rejection,want.reason)
  assert.equal(result.output?.value,want.output)
  if(!alt){
    const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',fileURLToPath(new URL('native.mjs',base)),fixture],{timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
    assert.deepEqual(native.trace,want.trace)
    assert.equal(native.reason,want.reason)
    assert.equal(native.output,want.output)
  }
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(steps))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,port).result,result)
  runs.push({result,envelope,witness})
}
const a=runs[2], b=runs.at(-1)
assert.deepEqual(a.result,b.result)
assert.throws(()=>replayLinkedModulePrefix(b.envelope,{...b.witness,prefix:a.witness.prefix},port),/mismatch/i)
console.log('6 exact runtime/source FIFO tapes, 5 native pulse traces, one equal-result opposite-origin replay refusal')
