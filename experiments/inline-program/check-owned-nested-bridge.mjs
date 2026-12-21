import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {nestedModel, controls} from './owned-nested-presence-model.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const source=readFileSync(new URL('lexical-callable-fixtures/owned-record/tree/entry.mjs',dir),'utf8')
const entry='./entry.mjs', read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const base=[['root','root'],['read','root','left'],['write','root','right',undefined],['read','root','right'],
  ['open','root','left','a'],['write','a','value',7],['open','root','right','b'],['write','b','value',7],
  ['child','root','left','again'],['read','again','value'],['write','again','value',11],['read','b','value'],
  ['read','a','value'],['read','a','value']]
const options={ownedRecords:'nested'}
const runs=[]
for(const [text,tape] of [
  [source,base], [source.replace('  box.right = undefined;\n',''),base.filter(x=>!(x[0]==='write'&&x[2]==='right'))],
  [source.replace('child.value = 7; })(box.right','child.value = 17; })(box.right'),
    base.map(x=>x[0]==='write'&&x[1]==='b'?[...x.slice(0,3),17]:x)],
]) {
  const reference=nestedModel(tape)
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,options))
  const m=createLinkedModuleStepper(envelope,read),prefix=[]
  for(let r;(r=m.step());) prefix.push(r)
  const out=m.result(), obs=reference.publicTrace.map(x=>x===undefined?{kind:'undefined'}:x)
  assert.deepEqual(out.trace.map(x=>x[1]),obs.slice(0,-1))
  assert.equal(out.output.value,obs.at(-1))
  const signals=prefix.flatMap(s=>s.signals.filter(s=>s.kind==='owned-record-write'))
  const ids=new Map([['',0]])
  const journal=signals.map(s=>{
    const path=(s.path??[]).join('.')
    const id=ids.get(path)
    assert.notEqual(id,undefined)
    if(s.value.kind==='owned-child') {
      const expected=ids.size
      ids.set(path?path+'.'+s.key:s.key,expected)
      return ['install',id,s.key,expected,s.value.replaced]
    }
    return ['scalar',id,s.key,s.value.value]
  })
  assert.equal(new Set(signals.filter(s=>s.value.kind==='owned-child').map(s=>s.value.id)).size,reference.allocated-1)
  assert.deepEqual(journal,reference.journal)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,out)
  runs.push({out,witness})
}
assert.deepEqual(runs[0].out,runs[1].out)
assert.throws(()=>replayLinkedModulePrefix(runs[1].witness.envelope,{...runs[1].witness,prefix:runs[0].witness.prefix},read),/prefix mismatch/)
controls()
console.log('3 linked nested cases + 2 native model controls; equal scalar outcomes and different absence journals')
