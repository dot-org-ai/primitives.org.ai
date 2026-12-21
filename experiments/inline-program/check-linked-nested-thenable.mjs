import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'

const id=n=>'./'+n+'.mjs',entry=id('entry'),owner=id('owner'),sibling=id('sibling')
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-nested-thenable/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
function native(source,expectedMode){
  const temp=mkdtempSync(join(tmpdir(),'owned-thenable-native-proof-'))
  try{
    mkdirSync(join(temp,expectedMode))
    for(const [name,text] of Object.entries(source))writeFileSync(join(temp,expectedMode,name),text)
    writeFileSync(join(temp,'native.mjs'),readFileSync(new URL('native.mjs',base),'utf8'))
    return JSON.parse(execFileSync('node',['--max-old-space-size=32',join(temp,'native.mjs'),expectedMode],
      {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
  }finally{rmSync(temp,{recursive:true,force:true})}
}
const histories=[]
for(const [mode,alternate] of [['resolved',false],['resolved',true],['innerreject',false],['getterthrow',false],['getterthrow',true]]){
  const text=Object.fromEntries([entry,owner,sibling].map(n=>[n,readFileSync(new URL(mode+'/'+n.slice(2),base),'utf8')]))
  if(alternate)text[owner]=mode==='resolved'?text[owner].replace('value: 7','value: 0'):text[owner].replace('throw 34','throw 33')
  const source=text[owner], hasJob=source.includes('return function(innerResolve')
  const innerScalar=Number(/      value: (\d+),/.exec(source)[1])
  const outerScalar=Number(/  value: (\d+),/.exec(source)[1])
  const getterObservation=Number(/        observe\((\d+)\)/.exec(source)[1])
  const after=Number(/    observe\((\d+)\);\n    reject/.exec(source)[1])
  const fulfilled=source.includes('innerResolve(this.value)')
  const finalValue=fulfilled?innerScalar:Number((hasJob?/innerReject\((\d+)\)/:/        throw (\d+);/).exec(source)[1])
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(text,entry,{asyncDag:'owned-nested-thenable-dag'}))
  const m=createLinkedModuleStepper(envelope,port),rows=[]
  for(let s;(s=m.step());)rows.push(s)
  const turns=rows.filter(r=>r.job.kind==='resolve-owned-thenable'),[outer,inner]=turns
  assert.deepEqual(turns.map(r=>[r.job.url,r.job.occurrence]),hasJob?[[owner,undefined],[owner,2]]:[[owner,undefined]])
  assert.deepEqual(outer.signals.map(s=>s.value.value),[outerScalar,getterObservation,after])
  assert.equal(outer.transitions.filter(t=>t[0]==='get-owned-nested-then').length,1)
  const get=outer.after.cells.find(c=>c.id===owner+':result')
  assert.equal(get.contents.kind,'uninitialized')
  if(hasJob){
    assert.equal(outer.transitions.some(t=>t[0]==='settle-owned-thenable'),false)
    assert.deepEqual(inner.signals.map(s=>s.value.value),[innerScalar])
    const pulse=rows.findIndex(r=>r.job.url===sibling&&r.job.kind==='then')
    assert(rows.indexOf(outer)<pulse&&pulse<rows.indexOf(inner))
  }else assert.equal(inner,undefined)
  const actual=m.result()
  assert.equal(actual.output?.value??actual.rejection,finalValue)
  assert.equal(actual.status,fulfilled?'ok':'PromiseRejection')
  if(!fulfilled)assert.equal(actual.rejectionOrigin,owner)
  const observed={trace:actual.trace.map(([,v])=>v),...(actual.output?{latest:actual.output.value}:{reason:actual.rejection})}
  assert.deepEqual(observed,native(text,mode))
  assert.throws(()=>createLinkedModuleStepper(envelope,{fixtureReplies:[]}),/does not admit fixture replies/)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(rows))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,port).result,actual)
  histories.push({actual,envelope,witness})
}
const [,,callRejection,,getRejection]=histories
assert.equal(callRejection.actual.rejection,getRejection.actual.rejection)
assert.equal(callRejection.actual.rejectionOrigin,getRejection.actual.rejectionOrigin)
assert.notDeepEqual(callRejection.actual.trace,getRejection.actual.trace)
assert.throws(()=>replayLinkedModulePrefix(getRejection.envelope,{...getRejection.witness,prefix:callRejection.witness.prefix},port),/prefix mismatch/)
console.log('5 native/linked nested thenable histories; real equal reason yet nonflattened inner job, incompatible replay')
