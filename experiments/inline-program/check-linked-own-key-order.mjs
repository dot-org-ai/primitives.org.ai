import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {orderedKeyModel,ownOrderControls} from './check-finite-own-key-order.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const src=readFileSync(new URL('lexical-callable-fixtures/owned-record/own-keys/entry.mjs',dir),'utf8')
const entry='./entry.mjs',read={exportRead:{module:entry,export:'latest',type:'boolean',cell:entry+':latest'}}
const a={n:0},b={n:1}
const fields=[a,'zebra','4294967295','10',b,'01',2,'4294967294','0','zebra','2',b].map(x=>['set',x])
const after=[...fields,['delete','zebra'],['delete',a],['set','zebra'],['set',a]]
const runs=[]
for(const text of [src,src.replace("Reflect.ownKeys(data)[9] === 'inherited'","Reflect.ownKeys(data)[10] === 'inherited'")]){
  const projected=[...text.matchAll(/Reflect\.ownKeys\(data\)\[([0-9]+)\] === (?:'([^']+)'|([ab]))/g)].map((m,i)=>{
    const keys=orderedKeyModel(i<10?fields:after)
    const arg=m[2]??(m[3]==='a'?a:b)
    return [+m[1],keys[+m[1]]===arg]
  })
  assert.equal(projected.length,14)
  const e=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'own-keys'}))
  const m=createLinkedModuleStepper(e,read),prefix=[]
  for(let r;(r=m.step());)prefix.push(r)
  const result=m.result(),s=prefix.flatMap(r=>r.signals)
  assert.deepEqual(result.trace.map(([,v])=>v),[99,...projected.slice(0,-1).map(x=>x[1])])
  assert.equal(result.output.value,projected.at(-1)[1])
  assert.deepEqual(s.filter(ev=>ev.kind==='owned-key-query').map(ev=>[ev.index,ev.matches]),projected)
  assert(s.filter(ev=>ev.kind==='owned-key-query').every(ev=>!Object.hasOwn(ev,'key')&&!Object.hasOwn(ev,'keys')))
  const witness={format:linkedReplayWitnessFormat,envelope:e,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(e,witness,read).result,result)
  runs.push({result,witness})
}
assert.deepEqual(runs[0].result,runs[1].result)
assert.throws(()=>replayLinkedModulePrefix(runs[1].witness.envelope,{...runs[1].witness,prefix:runs[0].witness.prefix},read),/prefix mismatch/)
console.log(await ownOrderControls(process.argv[2])+' native/target direct rows and 28 linked Boolean query projections')
