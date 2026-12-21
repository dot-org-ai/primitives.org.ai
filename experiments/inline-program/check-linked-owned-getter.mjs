import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {descriptorModel,getterControls} from './check-owned-getter-source.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const source=name=>readFileSync(new URL('lexical-callable-fixtures/owned-record/accessor/'+name+'.mjs',dir),'utf8')
const first=source('success')
const alternate=first.replace('const right = {__proto__:base};',
  'const alternate = { get points() { observe(this.raw); return this.raw + 1; } };\n(o => { o.flag = 9; })(alternate);\nconst right = {__proto__:alternate};')
assert.notEqual(first,alternate)
const entry='./entry.mjs', read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const d=value=>({kind:'data',value})
const getter=(thrown)=>({kind:'get',operand:'raw',add:1,thrown})
const runs=[]
for(const [text,mode] of [[first,'success'],[alternate,'alternate'],[source('abrupt'),'abrupt'],[source('no-setter'),'no-setter']]){
  let graph,tape
  if(mode==='success'||mode==='alternate'){
    graph={base:{parent:null,fields:{points:getter(),raw:d(5),flag:d(9)}},
      alternate:{parent:null,fields:{points:getter(),flag:d(9)}},
      left:{parent:'base',fields:{raw:d(7),flag:d(undefined)}},
      right:{parent:mode==='alternate'?'alternate':'base',fields:{raw:d(11)}}}
    tape=[['read','left','points'],['read','right','points'],['read','left','flag'],['read','right','flag'],
      ['read','left','missing'],['export','base','points']]
  } else {
    graph={base:{parent:null,fields:mode==='abrupt'?{fail:getter(42)}:{points:getter()}},
      child:{parent:'base',fields:{raw:d(8)}}}
    tape=mode==='abrupt'?[['observe',7],['write','child','run','next'],['read','child','fail']]:
      [['write','child','points',99],['export','child','points']]
  }
  const ref=descriptorModel(graph,tape)
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'accessor'}))
  const m=createLinkedModuleStepper(envelope,read),prefix=[]
  for(let r;(r=m.step());) prefix.push(r)
  const actual=m.result(),sig=prefix.flatMap(r=>r.signals)
  assert.deepEqual(actual.trace.map(([,v])=>v),ref.trace.map(v=>v===undefined?{kind:'undefined'}:v))
  assert.equal(actual.output?.value,ref.latest)
  const enters=sig.filter(s=>s.kind==='owned-getter-enter')
  const gets=ref.signals.filter(x=>x[0]==='get')
  const part=xs=>xs.map(x=>xs.indexOf(x))
  assert.deepEqual(part(enters.map(s=>s.receiver)),part(gets.map(s=>s[1])))
  assert.deepEqual(part(enters.map(s=>s.holder)),part(gets.map(s=>s[2])))
  if(mode==='abrupt'){
    assert.deepEqual(sig.filter(s=>['owned-member-reference','owned-argument-install','owned-getter-enter','owned-getter-throw','owned-ordinary-frame']
      .includes(s.kind)).map(s=>s.kind),['owned-member-reference','owned-argument-install','owned-getter-enter','owned-getter-throw'])
    assert.equal(sig.find(s=>s.kind==='owned-getter-throw').completion.value,ref.error)
  } else if(mode==='no-setter'){
    assert.equal(enters.length,0)
    assert.equal(sig.find(s=>s.kind==='owned-getter-write-throw').error,ref.error)
  }
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,actual)
  runs.push({actual,enters,witness})
}
assert.deepEqual(runs[0].actual,runs[1].actual)
assert.notDeepEqual(runs[0].enters,runs[1].enters)
assert.throws(()=>replayLinkedModulePrefix(runs[1].witness.envelope,{...runs[1].witness,prefix:runs[0].witness.prefix},read),/prefix mismatch/)
console.log('4 linked getter cases plus '+getterControls()+' independent native descriptor controls')
