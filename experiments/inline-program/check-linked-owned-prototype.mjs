import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {dataLookupCertificate,checkDataLookupCertificate,prototypeControls} from './check-owned-data-prototype-model.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const source=readFileSync(new URL('lexical-callable-fixtures/owned-record/prototype/success.mjs',dir),'utf8')
const changed=source.replace('const left = {__proto__: middle};','const left = {__proto__: base};')
assert.notEqual(source,changed)
const entry='./entry.mjs',read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const runs=[]
for(const [src,ancestor] of [[source,'middle'],[changed,'base']]) {
  const graph={base:{parent:null,fields:{level:5,root:8,run:'calc'}},middle:{parent:'base',fields:{}},
    left:{parent:ancestor,fields:{level:7,root:undefined}},right:{parent:'base',fields:{level:11}}}
  const routes=[]
  function get(receiver,key){
    const cert=dataLookupCertificate(graph,receiver,key)
    checkDataLookupCertificate(graph,receiver,key,cert)
    routes.push(cert)
    return cert.value
  }
  function member(receiver,a,b) {
    return get(receiver,'run')==='shadow'?a+b:a<b?a+b+get(receiver,'level'):a
  }
  const expected=[member('left',1,3),member('right',1,3),member('middle',1,3),
    get('left','root'),get('right','root'),3]
  graph.left.fields.run='shadow'
  expected.push(member('left',1,3),member('right',1,3))
  const latest=member('base',2,3)
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:src},entry,{ownedRecords:'prototype'}))
  const m=createLinkedModuleStepper(envelope,read),prefix=[]
  for(let r;(r=m.step());) prefix.push(r)
  const result=m.result(), signals=prefix.flatMap(r=>r.signals)
  assert.deepEqual(result.trace.map(([,v])=>v),expected.map(v=>v===undefined?{kind:'undefined'}:v))
  assert.equal(result.output.value,latest)
  const proto=signals.filter(s=>s.kind==='owned-prototype-create')
  const ids=Object.fromEntries(proto.map(s=>[s.cell.slice(entry.length+1),s.object]))
  ids.base=proto.find(s=>s.cell===entry+':middle').prototype
  assert.equal(proto.find(s=>s.cell===entry+':left').prototype,ids[ancestor])
  const refs=signals.filter(s=>s.kind==='owned-member-reference')
  const calls=routes.filter(r=>r.key==='run')
  assert.deepEqual(refs.map(s=>s.receiver),calls.map(x=>ids[x.receiver]))
  const targets=refs.map(s=>s.target), values=calls.map(c=>c.value)
  assert.deepEqual(targets.map(x=>targets.indexOf(x)),values.map(x=>values.indexOf(x)))
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,result)
  runs.push({result,routes,witness})
}
assert.deepEqual(runs[0].result,runs[1].result)
assert.notDeepEqual(runs[0].routes[0].route,runs[1].routes[0].route)
assert.throws(()=>replayLinkedModulePrefix(runs[1].witness.envelope,{...runs[1].witness,prefix:runs[0].witness.prefix},read),/prefix mismatch/)
console.log('2 exact linked graph routes; '+prototypeControls()+' independent finite native rows; same scalar alternate route refused on replay')
