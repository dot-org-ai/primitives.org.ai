import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {dataLookupCertificate,checkDataLookupCertificate} from './check-owned-data-prototype-model.mjs'

const graph={DerivedProto:{parent:'BaseProto',fields:{value:'override',peek:'peekOverride'}},
  BaseProto:{parent:null,fields:{value:'baseValue',peek:'basePeek'}}}
function superCall(home,receiver,key,arg,step,extra,fields,log){
  const start=graph[home].parent
  const route=dataLookupCertificate(graph,start,key)
  checkDataLookupCertificate(graph,start,key,route)
  log.push({home,start,key,target:route.value,receiver})
  if(route.value==='basePeek') return arg+step
  if(receiver===null) throw 'TypeError'
  return arg+step+fields[receiver].raw+(extra?fields[receiver].extra:0)
}
function finiteControls(){
  let count=0
  for(const arg of [1,8])for(const bias of [7,11])for(const key of ['value','peek'])for(const detach of [false,true]){
    class Base {value(n){return this.raw+n} peek(n){return n}}
    class Derived extends Base {value(n){return super.value(n+1)+this.extra} peek(n){return super.peek(n+1)}}
    const inst=new Derived()
    inst.raw=bias+2;inst.extra=bias
    const method=inst[key]
    let actual,expected
    try{actual=detach?method(arg):inst[key](arg)}catch(e){actual=e.name}
    try{expected=superCall('DerivedProto',detach?null:'obj',key,arg,1,true,{obj:{raw:bias+2,extra:bias}},[])}
    catch(e){expected=e}
    assert.equal(actual,expected)
    count++
  }
  return count
}
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const source=n=>readFileSync(new URL('lexical-callable-fixtures/owned-record/super-method/'+n+'.mjs',dir),'utf8')
const entry='./entry.mjs', read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const equal=source('success').replace('new Derived(11)','new Derived(7)')
const runs=[]
for(const [text,fail,right,first] of [[source('success'),false,11,'left'],[source('detached'),true,0,'left'],[equal,false,7,'left'],
  [equal.replace('observe(left.value(1))','observe(right.value(1))'),false,7,'right']]){
  const log=[],fields={left:{raw:9,extra:7},right:{raw:right+2,extra:right},base:{raw:3}}
  const call=(r,k,n)=>superCall('DerivedProto',r,k,n,fail?0:1,true,fields,log)
  const expected=fail?[call('left','value',1)]:[call(first,'value',1),call('right','value',1),4,call(null,'peek',4)]
  let final
  if(fail)assert.throws(()=>call(null,'value',2),e=>e==='TypeError')
  else final=call('right','value',2)
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'super-method'}))
  const m=createLinkedModuleStepper(envelope,read),prefix=[]
  for(let r;(r=m.step());) prefix.push(r)
  const out=m.result(),sig=prefix.flatMap(r=>r.signals)
  assert.deepEqual(out.trace.map(([,v])=>v),expected)
  assert.equal(out.output?.value,final)
  if(fail)assert.equal(sig.find(s=>s.kind==='owned-method-throw').error,'TypeError')
  const defs=sig.filter(x=>x.kind==='owned-class-define'), refs=sig.filter(x=>x.kind==='owned-super-reference')
  const bound=sig.filter(x=>x.kind==='owned-constructor-bind')
  const ids={left:bound[0].receiver,right:bound[1]?.receiver}
  assert.deepEqual(refs.map(x=>x.receiver),log.map(x=>x.receiver===null?null:ids[x.receiver]))
  assert.deepEqual(refs.map(x=>x.key),log.map(x=>x.key))
  assert(refs.every(x=>x.home===defs[1].prototype&&x.start===defs[0].prototype))
  const part=a=>a.map(v=>a.indexOf(v))
  assert.deepEqual(part(refs.map(x=>x.target)),part(log.map(x=>x.target)))
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,out)
  runs.push({out,witness})
}
assert.deepEqual(runs[2].out,runs[3].out)
assert.throws(()=>replayLinkedModulePrefix(runs[3].witness.envelope,{...runs[3].witness,prefix:runs[2].witness.prefix},read),/prefix mismatch/)
console.log('4 real super-reference projections and '+finiteControls()+' native source controls')
