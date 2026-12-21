import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {closeModel,closeControls} from './check-iterator-close-source-model.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const src=n=>readFileSync(new URL('lexical-callable-fixtures/owned-record/iterator-close/'+n+'.mjs',dir),'utf8')
const entry='./entry.mjs',read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const modelMethods=input=>closeModel(input).trace.flatMap(([k])=>k==='next'?['next']:k==='call-return'?['return']:[])
const cases=[
  [src('normal'),'normal','object',[0,1,20,0,1,2,2],undefined,undefined],
  [src('pending-throw'),'body-throw','throw',[0,1,20],42,'owned-for-of'],
  [src('break-throw'),'break','throw',[0,1,20],77,'return'],
  [src('set-throw'),'body-throw','throw',[0,1,20],'TypeError','owned-array-set'],
  [src('next-throw'),'step','throw',[0,1,1],31,'next'],
  [src('break-throw').replace('throw 77','throw 42'),'break','throw',[0,1,20],42,'return']
]
const runs=[]
for(const [source,stop,returnMode,expectedTrace,reason,origin] of cases){
  const e=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:source},entry,{ownedRecords:'owned-iterator'}))
  const m=createLinkedModuleStepper(e,read),prefix=[]
  for(let s;(s=m.step());)prefix.push(s)
  const result=m.result(),sig=prefix.flatMap(s=>s.signals)
  const met=stop==='normal'?['open',...modelMethods({stop:'break',returnMode}),'open',
    ...modelMethods({stop:'normal',returnMode}),'next']:['open',...(stop==='step'?['next']:[]),...modelMethods({stop,returnMode})]
  assert.deepEqual(sig.filter(s=>s.kind==='owned-iterator-call').map(s=>s.method),met)
  assert.deepEqual(result.trace.map(([,v])=>v),expectedTrace)
  const error=sig.find(s=>s.kind==='uncaught-synchronous-throw')?.completion
  if(reason===undefined){
    assert.equal(error,undefined)
    assert.equal(result.output.value,13)
  }else{
    assert.equal(error.value??error.reason,reason)
    assert.equal(error.origin.phase??error.origin.kind,origin)
    assert.equal(result.output,undefined)
  }
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,read).result,result)
  runs.push({result,witness})
}
const a=runs[1],b=runs[5]
assert.deepEqual(a.result.trace,b.result.trace)
assert.equal(a.result.status,b.result.status)
assert.equal(a.result.output,b.result.output)
assert.throws(()=>replayLinkedModulePrefix(b.witness.envelope,{...b.witness,prefix:a.witness.prefix},read),/prefix mismatch/)
console.log('6 actual linked close-order checks and '+closeControls()+' independent native cases')
