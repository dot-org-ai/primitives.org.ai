import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

function model(n,baseOffset,derivedOffset,fail){
  const brand=new Map([['Base',n+baseOffset]])
  const phases=['base-enter','Base-install','Base-write']
  if(fail)return {brands:[true,false],base:brand.get('Base'),phases:[...phases,'throw'],error:42}
  brand.set('Derived',n+derivedOffset)
  return {brands:[true,true], base:brand.get('Base'),derived:brand.get('Derived'),
    phases:[...phases,'this-bind','Derived-install','Derived-write','result-bind']}
}
function nativeControls(){
  let ncases=0
  for(const n of [7,11])for(const base of [0,2])for(const derived of [2,10])for(const fail of [false,true]){
    let retained
    class Base {
      #slot
      constructor(x){this.#slot=x;retained=this;if(fail)throw 42}
      static present(x){return #slot in x}
      static value(x){return x.#slot}
    }
    class Derived extends Base{
      #slot
      constructor(x){super(x+base);this.#slot=x+derived}
      static present(x){return #slot in x}
      static value(x){return x.#slot}
    }
    let error
    try{new Derived(n)}catch(e){error=e}
    const expected=model(n,base,derived,fail)
    const brands=[Base.present(retained),Derived.present(retained)]
    assert.deepEqual(brands,expected.brands)
    assert.equal(Base.value(retained),expected.base)
    if(brands[1])assert.equal(Derived.value(retained),expected.derived)
    assert.equal(error,expected.error)
    ncases++
  }
  return ncases
}

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const source=n=>readFileSync(new URL('lexical-callable-fixtures/owned-record/derived-private/'+n+'.mjs',dir),'utf8')
const entry='./entry.mjs', read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const success=source('success'), equal=success.replace('this.#slot = n + 10','this.#slot = n + 2')
const fault=source('base-throw')
let count=0
const runs=[]
for(const [text,mode] of [[success,'success'],[equal,'equal'],[source('wrong-brand'),'wrong'],[fault,'abort'],
  [fault.replace('super(n + 2)','super(n + 5)'),'abort']]){
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'derived-private'}))
  const m=createLinkedModuleStepper(envelope,read),prefix=[]
  for(let s;(s=m.step());)prefix.push(s)
  const out=m.result(), sig=prefix.flatMap(r=>r.signals)
  const phase=sig.filter(s=>['owned-constructor-enter','owned-private-install','owned-private-write','owned-derived-this-bind',
    'owned-constructor-bind','owned-constructor-throw'].includes(s.kind))
  const mapped=phase.map(s=>s.kind==='owned-constructor-enter'?'base-enter':
    s.kind==='owned-derived-this-bind'?'this-bind':s.kind==='owned-constructor-bind'?'result-bind':
      s.kind==='owned-constructor-throw'?'throw':s.brand.slice(entry.length+1)+'-'+s.kind.slice('owned-private-'.length))
  const expected=model(mode==='abort'?9:7,text.includes('super(n + 5)')?5:2,mode==='success'?10:2,mode==='abort')
  assert.deepEqual(mapped.slice(0,expected.phases.length),expected.phases)
  assert.equal(phase[0].newTarget,entry+':Derived')
  assert.equal(phase[0].argument.value,expected.base)
  assert(phase.slice(0,expected.phases.length).filter(s=>s.receiver!==undefined).every(s=>s.receiver===phase[0].receiver))
  assert(sig.filter(s=>s.kind.startsWith('owned-private-')).every(s=>!Object.hasOwn(s,'value')))
  assert.doesNotMatch(JSON.stringify(m.snapshot()),/#slot/)
  if(mode==='abort'){
    assert.equal(out.output,undefined)
    assert.deepEqual(out.trace.map(([,v])=>v),[7])
    assert.equal(phase.at(-1).completion.value,expected.error)
    assert.equal(m.snapshot().cells.find(c=>c.id===entry+':child').contents.kind,'uninitialized')
  }else if(mode==='wrong'){
    assert.equal(out.output,undefined)
    assert.deepEqual(out.trace.map(([,v])=>v),[10,10,10])
    const reject=sig.find(s=>s.kind==='owned-private-reject')
    assert.equal(reject.brand,entry+':Derived')
    assert.equal(reject.receiver,phase.filter(s=>s.kind==='owned-private-install').at(-1).receiver)
  }else{
    const right=model(11,2,mode==='success'?10:2,false)
    assert.deepEqual(out.trace.map(([,v])=>v),[expected.base+1,expected.derived+1,right.base+1+right.derived,right.base+2,right.derived+2])
    assert.equal(out.output.value,expected.base+2+expected.derived)
    const [a,b]=sig.filter(s=>s.kind==='owned-private-read')
    assert.equal(a.receiver,b.receiver)
    assert.notEqual(a.brand,b.brand)
  }
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,out)
  runs.push({out,witness})
  count++
}
assert.deepEqual(runs[3].out,runs[4].out)
assert.throws(()=>replayLinkedModulePrefix(runs[4].witness.envelope,{...runs[4].witness,prefix:runs[3].witness.prefix},read),/prefix mismatch/)
console.log(count+' exact class-brand phase projections and '+nativeControls()+' native partial-brand controls')
