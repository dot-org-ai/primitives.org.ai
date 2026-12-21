import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {privateCase,brandControls} from './check-lexical-private-brand-model.mjs'
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const source=name=>readFileSync(new URL('lexical-callable-fixtures/owned-record/private/'+name+'.mjs',dir),'utf8')
const first=source('wrong-brand')
const allowed=first.replace('const alien = new Second(7);','const alien = new First(7);')
const entry='./entry.mjs', read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const runs=[]
for(const [text,mode,want] of [[source('success'),'success',[10,14,10,5]],[first,'wrong',[5,5,10,10]],
  [allowed,'allowed',[5,5,10,10,10]],[source('wrong-prototype'),'unbranded',[5,10]]]){
  const completion=privateCase({classOf:mode==='wrong'?'B':mode==='unbranded'?'NoBrand':'A',methodOwner:'A',raw:9,
    delta:1,before:5})
  const env=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'private-class'}))
  const m=createLinkedModuleStepper(env,read),prefix=[]
  for(let r;(r=m.step());)prefix.push(r)
  const out=m.result(), sig=prefix.flatMap(r=>r.signals)
  assert.deepEqual(out.trace.map(([,v])=>v),want)
  const events=sig.filter(x=>x.kind.startsWith('owned-private-'))
  assert(events.every(e=>!Object.hasOwn(e,'value')))
  assert.doesNotMatch(JSON.stringify(m.snapshot()),/#slot/)
  const install=events.filter(x=>x.kind==='owned-private-install')
  const refs=sig.filter(x=>x.kind==='owned-member-reference')
  const reject=events.filter(x=>x.kind==='owned-private-reject')
  if(completion.published) {
    assert.equal(reject.length,0)
    assert.equal(out.output.value,mode==='success'?15:5)
    if(mode==='success'){
      assert.equal(refs[0].target,refs[1].target)
      assert.notEqual(refs[0].receiver,refs[1].receiver)
      assert.equal(install[0].brand,install[1].brand)
      assert.notEqual(install[0].brand,install[2].brand)
    }else assert.equal(install[0].brand,install[1].brand)
  }else {
    assert.equal(out.output,undefined)
    assert.equal(out.status,'SourceThrow')
    assert.equal(reject.length,1)
    assert.equal(reject[0].brand,install[0].brand)
    assert.equal(reject[0].receiver,refs.at(-1).receiver)
    assert.equal(refs[0].target,refs.at(-1).target)
    assert.equal(events.at(-2).kind,'owned-private-reject')
    assert.equal(events.at(-1).error,completion.error)
  }
  const witness={format:linkedReplayWitnessFormat,envelope:env,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(env,witness,read).result,out)
  runs.push({out,witness})
}
assert.deepEqual(runs[1].out.trace,runs[2].out.trace.slice(0,-1))
assert.throws(()=>replayLinkedModulePrefix(runs[2].witness.envelope,{...runs[2].witness,prefix:runs[1].witness.prefix},read),/prefix mismatch/)
console.log('4 linked private cases plus '+brandControls()+' finite native identity controls; no private scalar journal or binding publication on failure')
