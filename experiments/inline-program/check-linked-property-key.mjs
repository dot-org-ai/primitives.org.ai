import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {keyControls,keyModel} from './check-property-key-source-model.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const {createOwnedPropertyKeys}=await import(new URL('owned-property-key.mjs',dir))
const source=readFileSync(new URL('lexical-callable-fixtures/owned-record/property-key/entry.mjs',dir),'utf8')
const entry='./entry.mjs', read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const scope=createOwnedPropertyKeys()
const x={kind:'symbol',description:'same'}, y={...x}
const a=scope.symbol('same'), b=scope.symbol('same')
const targetKey=k=>k===x?a:k===y?b:k
const keys=[0,-0,1,'0','01','1',-1,'-1',x,y]
let direct=0
for(const l of keys)for(const r of keys){
  assert.equal(scope.resolve(targetKey(l))===scope.resolve(targetKey(r)),keyModel(l)===keyModel(r))
  direct++
}
for(const value of [Infinity,NaN,0.5,Number.MAX_SAFE_INTEGER+1]) assert.throws(()=>scope.resolve(value),/Invalid internal property key/)
const equal=source.replace('return n + 11','return n + 7')
const runs=[]
for(const [text,first,extra] of [[source,0,11],[equal,0,7],[equal.replace('let key = first','let key = second'),1,7]]){
  const wire=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'property-key'}))
  const m=createLinkedModuleStepper(wire,read),prefix=[]
  for(let r;(r=m.step());)prefix.push(r)
  const out=m.result(),sig=prefix.flatMap(x=>x.signals)
  const refs=sig.filter(x=>x.kind==='owned-member-reference')
  const write=sig.find(x=>x.kind==='owned-key-binding-write')
  assert.deepEqual(refs.map(x=>x.key.id),[first,1,1])
  assert.equal(write.key.id,1)
  assert(sig.indexOf(refs[0])<sig.indexOf(write)&&sig.indexOf(write)<sig.indexOf(refs[1]))
  assert.equal(new Set(refs.map(r=>r.receiver)).size,1)
  assert.equal(refs[0].target===refs[1].target,first===1)
  const snapshot=m.snapshot(), fields=snapshot.cells.find(x=>x.id===entry+':data').contents.fields
  const projection=fields.map(([k,v])=>[typeof k==='string'?k:k.id,v.value])
  assert.deepEqual(projection,[[0,2],[1,3],['1',6]])
  assert.doesNotMatch(JSON.stringify(snapshot),/description|same/)
  assert.deepEqual(out.trace.map(([,v])=>v),[2,3,5,6,first===0?8:extra+1,extra+1])
  assert.equal(out.output.value,extra+2)
  const witness={format:linkedReplayWitnessFormat,envelope:wire,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(wire,witness,read).result,out)
  runs.push({out,witness})
}
assert.deepEqual(runs[1].out,runs[2].out)
assert.throws(()=>replayLinkedModulePrefix(runs[2].witness.envelope,{...runs[2].witness,prefix:runs[1].witness.prefix},read),/prefix mismatch/)
console.log(direct+' independent direct key equivalences; 3 linked projections, '+keyControls()+' separate native cases; equal-output key retarget refused')
