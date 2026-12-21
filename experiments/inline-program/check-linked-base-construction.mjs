import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {classControls} from './check-class-construction-model.mjs'
import {dataLookupCertificate,checkDataLookupCertificate} from './check-owned-data-prototype-model.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const entry='./entry.mjs', read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const src=n=>readFileSync(new URL('lexical-callable-fixtures/owned-record/class/'+n+'.mjs',dir),'utf8')
// Projection of the earlier construction relation with no field initializers.
// Child binding is installed after the body, not just after allocation/write.
function description(abrupt,arg,ignoredReturn){
  const graph={prototype:{parent:null,fields:{add:'P:add',getValue:'P:getValue'}}}
  const bindings=new Set(), journal=[], trace=[]
  function construct(id,x,primitive){
    assert(!graph[id])
    graph[id]={parent:'prototype',fields:{}}
    journal.push(['enter',id],['write',id,x])
    graph[id].fields.raw=x
    if(abrupt){journal.push(['throw',42]);return}
    assert.equal(typeof primitive,'number')
    bindings.add(id)
    journal.push(['bind',id])
  }
  const routes=[]
  function access(id,key){
    assert(bindings.has(id))
    const proof=dataLookupCertificate(graph,id,key)
    checkDataLookupCertificate(graph,id,key,proof)
    return proof
  }
  function call(id,key,...args){
    const method=access(id,key)
    routes.push(method)
    return access(id,'raw').value+args.reduce((a,b)=>a+b,0)
  }
  if(abrupt){trace.push(7);construct('child',arg);return {bindings,journal,trace,routes}}
  construct('left',7,ignoredReturn);construct('right',11,ignoredReturn)
  trace.push(call('left','add',1,2),call('right','add',1,2))
  graph.left.fields.raw=19
  trace.push(call('left','getValue',0),access('right','raw').value)
  return {bindings,journal,trace,routes,latest:call('right','add',2,3)}
}
const good=src('success'), bad=src('abrupt')
const runs=[]
for(const [text,abrupt,arg,ignored] of [[good,false,0,99],[good.replace('return 99','return 49'),false,0,49],
  [bad,true,9],[bad.replace('new Boom(9)','new Boom(19)'),true,19]]){
  const expected=description(abrupt,arg,ignored)
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'class'}))
  const m=createLinkedModuleStepper(envelope,read),prefix=[]
  assert.equal(m.snapshot().cells.find(c=>c.id===entry+':'+(abrupt?'Boom':'Point')).contents.kind,'uninitialized')
  for(let r;(r=m.step());) prefix.push(r)
  const out=m.result(),s=prefix.flatMap(x=>x.signals)
  assert.deepEqual(out.trace.map(([,v])=>v),expected.trace)
  assert.equal(out.output?.value,expected.latest)
  const stage=s.filter(x=>x.kind.startsWith('owned-constructor-'))
  const receiverIDs=new Map(stage.filter(x=>x.kind==='owned-constructor-enter').map(x=>[x.receiver,x.cell.slice(entry.length+1)]))
  const journal=stage.map(x=>{
    const kind=x.kind.slice('owned-constructor-'.length)
    if(kind==='throw')return [kind,x.completion.value]
    if(kind==='write')return [kind,receiverIDs.get(x.receiver),x.value.value]
    return [kind,receiverIDs.get(x.receiver)]
  })
  assert.deepEqual(journal,expected.journal)
  const refs=s.filter(x=>x.kind==='owned-member-reference')
  assert.deepEqual(refs.map(x=>receiverIDs.get(x.receiver)),expected.routes.map(x=>x.receiver))
  if(!abrupt){
    const partition=x=>x.map(id=>x.indexOf(id))
    assert.deepEqual(partition(refs.map(x=>x.target)),partition(expected.routes.map(x=>x.value)))
    const shared=stage.filter(x=>x.kind==='owned-constructor-enter')
    assert.equal(shared[0].prototype,shared[1].prototype)
    assert.notEqual(shared[0].receiver,shared[1].receiver)
    assert(![shared[0].receiver,shared[1].receiver].includes(shared[0].prototype))
  }else assert.equal(m.snapshot().cells.find(c=>c.id===entry+':child').contents.kind,'uninitialized')
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,out)
  runs.push({out,journal,witness})
}
assert.deepEqual(runs[0].out,runs[1].out)
assert.deepEqual(runs[2].out,runs[3].out)
assert.notDeepEqual(runs[2].journal,runs[3].journal)
assert.throws(()=>replayLinkedModulePrefix(runs[3].witness.envelope,{...runs[3].witness,prefix:runs[2].witness.prefix},read),/prefix mismatch/)
console.log('4 live Construct/prototype projections and '+classControls()+' native model controls; no publication on constructor abort')
