import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/custom-async-from-sync/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const entry='./entry.mjs'
const compile=code=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:code},entry,{ownedRecords:'owned-async-from-sync'}))
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
function projection(code){
  const [,at,vy]=/if \(n === (\d+)\)\s+return \{ done: false, value: Promise.reject\((\d+)\)/.exec(code)??[]
  const [,rk,rv]=/return \{ value: Promise\.(resolve|reject)\((\d+)\)/.exec(code)
  const [,stop,kind,thrown]=/if \(item === (\d+)\)\s+(break|throw)(?: (\d+))?/.exec(code)??[]
  const queue=[],trace=[],methods=['open'],turns=[],valueCloses=[]
  let n=0,latest=0,nextId=0,reason,origin,output
  const pulse=i=>queue.push(()=>{trace.push(i);if(i<85)pulse(i+1)})
  function call(method){
    methods.push(method)
    const id=++nextId, isNext=method==='next'
    trace.push(isNext?10+n:90)
    queue.push(()=>{
      turns.push([id,method,'unwrap'])
      const rejects=isNext?n+1===Number(at):rk==='reject'
      if(isNext&&rejects){trace.push(90);methods.push('return');valueCloses.push(Number(vy))}
      queue.push(()=>{
        turns.push([id,method,'consumer'])
        if(!isNext){
          if(kind==='throw'){reason=Number(thrown);origin='owned-for-of'}
          else if(rejects){reason=Number(rv);origin='return-value'}
          else {output=latest;trace.push(output)}
        }else if(rejects){reason=Number(vy);origin='next-value'}
        else if(n===3){output=latest;trace.push(output)}
        else{
          latest=++n;trace.push(latest)
          call(n===Number(stop)?'return':'next')
        }
      })
    })
  }
  pulse(80);call('next')
  while(queue.length)queue.shift()()
  return {trace,methods,turns,valueCloses,reason,origin,output}
}
const runs=[]
for(const name of ['break','value-reject','return-reject','body-throw','exhaust','equal']){
  let code=readFileSync(new URL((name==='equal'?'return-reject':name)+'/emitted/entry.mjs',base),'utf8')
  if(name==='equal')code=code.replace('Promise.reject(77)','Promise.reject(43)')
  const want=projection(code), envelope=compile(code), runner=createLinkedModuleStepper(envelope,port), steps=[]
  for(let step;(step=runner.step());)steps.push(step)
  const all=steps.flatMap(s=>s.signals), result=runner.result()
  assert.deepEqual(all.filter(s=>s.kind==='owned-async-iterator-call').map(s=>s.method),want.methods)
  assert.deepEqual(all.filter(s=>s.kind==='owned-async-iterator-turn').map(s=>[s.requestId,s.method,s.phase]),want.turns)
  assert.deepEqual(all.filter(s=>s.kind==='owned-async-from-sync-value-close').map(s=>s.value),want.valueCloses)
  for(const step of steps){
    if(step.after.asyncIterator?.phase==='unwrap')
      assert(!step.signals.some(s=>s.kind==='owned-async-iterator-close'))
  }
  const error=all.find(s=>s.kind==='owned-async-iterator-throw')?.completion
  assert.equal(error?.origin.phase??error?.origin.kind,want.origin)
  assert.deepEqual(result.trace.map(([,value])=>value),want.trace)
  assert.equal(result.output?.value,want.output)
  assert.equal(result.rejection,want.reason)
  if(name!=='equal')for(const exe of ['node','bun']){
    const native=JSON.parse(execFileSync(exe,[fileURLToPath(new URL('native.mjs',base)),name],{timeout:2000,maxBuffer:8192}))
    assert.deepEqual(native.trace,want.trace)
    assert.equal(native.reason,want.reason)
    assert.equal(native.output,want.output)
  }
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(steps))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,port).result,result)
  runs.push({result,envelope,witness})
}
const a=runs[3],b=runs.at(-1)
assert.deepEqual(a.result,b.result)
assert.throws(()=>replayLinkedModulePrefix(b.envelope,{...b.witness,prefix:a.witness.prefix},port),/mismatch/i)
console.log('6 exact Async-from-Sync FIFO projections, 5 native controls each Node/Bun, equal outputs can preserve distinct owners')
