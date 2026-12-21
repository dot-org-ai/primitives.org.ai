import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {setRelation,setControls} from './check-set-effect-prefix.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const source=name=>readFileSync(new URL('lexical-callable-fixtures/owned-record/'+name+'.mjs',dir),'utf8')
const success=source('setter/success'), abrupt=source('setter/abrupt')
const entry='./entry.mjs', read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const runs=[]
for(const [text,mode] of [[success,'success'],[success.replace('return 99','return 53'),'success'],
  [abrupt,'abrupt'],[abrupt.replace('child.value = 9','child.value = 31'),'abrupt'],[source('accessor/no-setter'),'no-setter']]){
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'setter'}))
  const m=createLinkedModuleStepper(envelope,read),prefix=[]
  for(let r;(r=m.step());) prefix.push(r)
  const actual=m.result(),sig=prefix.flatMap(r=>r.signals)
  const set=sig.filter(s=>s.kind.startsWith('owned-setter-')&&s.kind!=='owned-setter-install')
  const enters=set.filter(s=>s.kind==='owned-setter-enter'),writes=set.filter(s=>s.kind==='owned-setter-write')
  if(mode==='success'){
    const values=[7,11,13].map(rhs=>setRelation({slot:'setter',rhs,prior:5,returned:53}).completion.value)
    const found=sig.filter(s=>s.kind==='owned-getter-enter'&&s.key==='fresh')
    assert.equal(found.length,1)
    assert(sig.indexOf(found[0])<sig.indexOf(enters[0]))
    assert.deepEqual(enters.map(s=>s.argument.value),values)
    assert.deepEqual(writes.map(s=>s.value.value),[values[0]+1,values[1]+1,values[2]])
    assert.deepEqual(enters.map(s=>s.receiver),writes.map(s=>s.receiver))
    assert.equal(new Set(enters.map(s=>s.holder)).size,1)
    assert.equal(new Set(enters.map(s=>s.receiver)).size,2)
    assert.deepEqual(actual.trace.map(([,v])=>v),[88,values[0],8,5,12,{kind:'undefined'},13,19,12])
    assert.equal(actual.output.value,5)
  } else {
    assert.equal(actual.output,undefined)
    assert.equal(actual.status,'SourceThrow')
    if(mode==='abrupt'){
      const rhs=Number(/child.value = ([0-9]+)/.exec(text)[1])
      const ref=setRelation({slot:'setter',prior:7,rhs,throws:42})
      assert.deepEqual(set.map(s=>s.kind),['owned-setter-enter','owned-setter-write','owned-setter-throw'])
      assert.equal(enters[0].receiver,writes[0].receiver)
      assert.equal(writes[0].value.value,ref.state.stored)
      assert.equal(set.at(-1).completion.value,ref.completion.throw)
      assert.deepEqual(actual.trace.map(([,v])=>v),[7])
      assert.notEqual(prefix.at(-1).after.cells.find(c=>c.id===entry+':latest').contents.kind,'number')
    } else {
      assert.equal(set.length,0)
      assert(!sig.some(s=>s.kind==='owned-getter-enter'))
      assert.equal(sig.find(s=>s.kind==='owned-getter-write-throw').error,setRelation({slot:'getter-only',prior:5,rhs:99}).completion.throw)
    }
  }
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,actual)
  runs.push({actual,witness})
}
assert.deepEqual(runs[0].actual,runs[1].actual)
assert.deepEqual(runs[2].actual,runs[3].actual)
assert.throws(()=>replayLinkedModulePrefix(runs[3].witness.envelope,{...runs[3].witness,prefix:runs[2].witness.prefix},read),/prefix mismatch/)
console.log('5 linked Set journeys plus '+setControls()+' native outcomes; abrupt same-result different write prefix refused')
