import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {generatorControls} from './check-direct-generator-source-model.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const {lowerGenerator,startGenerator,stepGenerator,generatorControlFormatV2,generatorPlanFormatV2,generatorUndefined}=
  await import(new URL('portable-generator.mjs',dir))
const plan={...lowerGenerator('export function* run(cell){try{cell=yield cell;cell=yield cell;return cell;}finally{observe(cell);}}'),
  format:generatorPlanFormatV2}
const entered=v=>v===undefined?generatorUndefined:v
const tag=v=>v===undefined?{kind:'undefined'}:{kind:v===null?'null':typeof v,value:v}
// Source-side finite state machine clipped to /28 next / return. The second
// suspension's value is replaced by the third resume before normal completion.
function model(seed,tape){
  let phase=0, cell=seed, done=false
  const effects=[],rows=[]
  for(const [method,...args] of tape){
    const value=args[0]
    let answer
    if(done)answer={done:true,value:method==='return'?value:undefined}
    else if(method==='return'){
      if(phase>0)effects.push(cell)
      done=true;answer={done:true,value}
    }else if(phase===0){
      phase=1;answer={done:false,value:cell}
    }else if(phase===1){
      phase=2;cell=value;answer={done:false,value:cell}
    }else{
      cell=value;effects.push(cell);done=true;answer={done:true,value:cell}
    }
    rows.push({method,argc:args.length,answer,effects:[...effects]})
  }
  return rows
}
let checks=0
for(const seed of [0,7])for(const a of [[],[undefined],[null],[9]])for(const b of [[],[undefined],[null],[5]])
for(const end of [['next',0],['return',null]]){
  const tape=[['next',...a],['next',...b],end,['next',9],['return',7]]
  let snapshot=startGenerator(plan,seed)
  const visible=[]
  function* direct(cell){try{cell=yield cell;cell=yield cell;return cell}finally{visible.push(cell)}}
  const native=direct(seed), expected=model(seed,tape)
  for(const [i,[method,...args]] of tape.entries()){
    assert.deepEqual(native[method](...args),expected[i].answer)
    assert.deepEqual(visible,expected[i].effects)
    const req={format:generatorControlFormatV2,kind:method,value:entered(args[0]),step:snapshot.journal.length}
    const next=stepGenerator(plan,snapshot,req)
    assert.deepEqual(next.result,{...expected[i].answer,value:entered(expected[i].answer.value)})
    assert.deepEqual(next.state.observations,expected[i].effects.map(entered))
    if(i===1&&args[0]===undefined) {
      const bad=structuredClone(next.state);bad.frame.cell=null
      assert.throws(()=>stepGenerator(plan,bad,{format:generatorControlFormatV2,kind:'return',value:0,step:bad.journal.length}))
    }
    snapshot=next.state
  }
  checks++
}
const dirSource=new URL('lexical-callable-fixtures/owned-record/generator-direct/entry.mjs',dir)
const original=readFileSync(dirSource,'utf8')
const entry='./entry.mjs',read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const variants=[[original,['next']],[original.replace('const missing = a.next();','const missing = a.next(undefined);'),['next',undefined]],
  [original.replace('const repeated = a.next(8);','const repeated = a.return();'),['next']]]
const runs=[]
for(const [src,resume] of variants){
  const e=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:src},entry,{ownedRecords:'owned-generator-direct'}))
  const m=createLinkedModuleStepper(e,read),prefix=[]
  for(let x;(x=m.step());)prefix.push(x)
  const result=m.result(), events=prefix.flatMap(p=>p.signals)
  const terminal=src.includes('repeated = a.return')?['return']:['next',8]
  const expected=[
    ...model(5,[['next',99],resume,['return',null],terminal,['return',7]]).map(x=>['a',x]),
    ...model(9,[['next',null],['next',null],['next',0]]).map(x=>['b',x]),
    ...model(12,[['return',8]]).map(x=>['c',x]),
  ]
  assert.deepEqual(events.filter(x=>x.kind==='owned-generator-result').map(s=>[s.instance,s.done,s.value]),
    expected.map(([id,row])=>[entry+':'+id,row.answer.done,tag(row.answer.value)]))
  assert.deepEqual(result.trace.map(([,v])=>v),[5,false,generatorUndefined,false,generatorUndefined,null,true,generatorUndefined,true,7,9,null,false,0,true,8])
  assert.equal(result.output.value,0)
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,read).result,result)
  runs.push({result,witness})
}
assert.deepEqual(runs[0].witness.prefix,runs[1].witness.prefix)
assert.deepEqual(runs[0].result,runs[2].result)
assert.throws(()=>replayLinkedModulePrefix(runs[2].witness.envelope,{...runs[2].witness,prefix:runs[0].witness.prefix},read),/prefix mismatch/)
console.log(checks+' admitted direct generator tapes + 3 linked cases; '+generatorControls()+' broader native-only controls')
