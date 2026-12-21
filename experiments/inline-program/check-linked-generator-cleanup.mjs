import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const {lowerGenerator,startGenerator,stepGenerator,controlFormat}=await import(new URL('portable-generator.mjs',dir))
const file=n=>readFileSync(new URL('lexical-callable-fixtures/owned-record/generator-iterator/'+n+'.mjs',dir),'utf8')
const generatorSource='export function* run(cell){try{yield cell+1;yield cell+2;return cell+99;}finally{observe(cell);}}'
const entry='./entry.mjs',read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
function sourceLoop(cell,stopAfter,throwing,dropLast){
  const journal=[['open','start',0]],observable=[]
  let completed=0
  for(const increment of [1,2]){
    journal.push(['next','yield',completed])
    completed++
    if(!(dropLast&&increment===2))observable.push(cell+increment)
    if(completed===stopAfter){
      journal.push(['return','done',completed-1])
      observable.push(cell)
      return {journal,observable,...(throwing?{error:42}:{})}
    }
  }
  journal.push(['next','done',2]);observable.push(cell)
  return {journal,observable}
}
const plan=lowerGenerator(generatorSource)
let finite=0
for(const cell of [0,7,30])for(const stop of [1,2,3]){
  const model=sourceLoop(cell,stop,false,false)
  const effects=[]
  function* control(n){try{yield n+1;yield n+2;return n+99}finally{effects.push(n)}}
  const generator=control(cell)
  let state=startGenerator(plan,cell)
  for(const [method,status,pc] of model.journal.slice(1)){
    const at=stepGenerator(plan,state,{format:controlFormat,kind:method,step:state.journal.length,value:0})
    const native=generator[method](0)
    assert.deepEqual(at.result,native)
    assert.equal(at.state.frame.status,status)
    assert.equal(at.state.frame.pc,pc)
    assert.deepEqual(at.state.observations,effects)
    state=at.state
  }
  assert.deepEqual(effects,[cell])
  finite++
}
const normal=file('normal')
const alternative=normal.replace('  observe(item);\n  break;', '  if(item === 11) { observe(item); continue; }\n  break;')
const runs=[]
for(const [source,loops] of [[normal,[[10,1,false,false],[20,3,false,false]]],
  [file('throw'),[[30,2,true,false]]],[alternative,[[10,2,false,true],[20,3,false,false]]]]){
  const expected=loops.map(args=>sourceLoop(...args))
  const e=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:source},entry,{ownedRecords:'owned-generator-iterator'}))
  assert.deepEqual(e.modules[0].steps.find(s=>s[0]==='owned-generator-def')[2],plan)
  const m=createLinkedModuleStepper(e,read),prefix=[]
  for(let r;(r=m.step());)prefix.push(r)
  const result=m.result(),sig=prefix.flatMap(r=>r.signals)
  assert.deepEqual(sig.filter(s=>s.kind==='owned-generator-control').map(s=>[s.method,s.status,s.pc]),expected.flatMap(x=>x.journal))
  assert.deepEqual(result.trace.map(([,v])=>v),expected.flatMap(x=>x.observable))
  const error=expected.find(x=>x.error)?.error
  assert.equal(sig.find(s=>s.kind==='uncaught-synchronous-throw')?.completion.value,error)
  assert.equal(result.output?.value,error===undefined?7:undefined)
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,read).result,result)
  runs.push({result,witness})
}
assert.deepEqual(runs[0].result,runs[2].result)
assert.throws(()=>replayLinkedModulePrefix(runs[2].witness.envelope,{...runs[2].witness,prefix:runs[0].witness.prefix},read),/prefix mismatch/)
console.log(finite+' exact Values control tapes and 3 real linked for-of projections')
