import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {expected} from './check-thenable-resolution-source.mjs'

const id=n=>'./'+n+'.mjs',entry=id('entry'),owner=id('owner'),sibling=id('sibling')
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-thenable/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
// Only original fixture grammar, no target parser, no arbitrary source eval.
function sourceRelation(source){
  const m=/\n  value: (\d+),\n  then\(resolve, reject\) \{\n([\s\S]*?)\n  \}/.exec(source)
  assert(m)
  const receiver=+m[1], callbacks=[], effects=[]
  for(const line of m[2].split('\n').map(x=>x.trim())){
    const op=/^(?:(observe|resolve|reject)\((this.value|\d+)\)|((?:throw)) (\d+));$/.exec(line)
    assert(op,line)
    const kind=op[1]??op[3],value=(op[2]??op[4])==='this.value'?receiver:+(op[2]??op[4])
    if(kind==='observe')effects.push(value)
    else callbacks.push([kind,value])
    if(kind==='throw')break
  }
  const {settled:[kind,value]}=expected('callable',callbacks)
  return {kind,value,effects}
}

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
for(const [mode,change] of [['resolved',null],['before',null],['rejected',null],['rejected','same42'],['resolved','receiver0']]){
  const text=Object.fromEntries([entry,owner,sibling].map(n=>[n,readFileSync(new URL(mode+'/'+n.slice(2),base),'utf8')]))
  if(change==='same42')text[owner]=text[owner].replace('reject(22)','reject(42)')
  if(change==='receiver0')text[owner]=text[owner].replace('value: 7','value: 0')
  const r=sourceRelation(text[owner])
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(text,entry,{asyncDag:'owned-thenable-dag'}))
  const m=createLinkedModuleStepper(envelope,port), rows=[]
  for(let step;(step=m.step());)rows.push(step)
  const binding=s=>s.cells.find(c=>c.id===owner+':result').contents
  const gets=rows.flatMap((row,index)=>row.transitions.filter(t=>t[0]==='get-owned-then').map(t=>[index,t[1]]))
  assert.deepEqual(gets,[[0,owner]])
  assert.deepEqual(rows.slice(1,4).map(row=>[row.job.kind,row.job.url]),
    [['resolve-owned-thenable',owner],['then',sibling],['resume',owner]])
  const adoption=rows[1]
  assert.deepEqual(adoption.transitions.filter(t=>t[0]==='settle-owned-thenable'),
    [['settle-owned-thenable',owner,r.kind==='fulfill',r.value]])
  assert.deepEqual(adoption.signals.filter(s=>s.kind==='observe').map(s=>s.value.value),r.effects)
  assert(rows.slice(0,3).every(row=>binding(row.after).kind==='uninitialized'))
  const actual=m.result()
  if(r.kind==='fulfill')assert.equal(actual.output.value,r.value)
  else{
    assert.equal(actual.rejection,r.value)
    assert.equal(actual.rejectionOrigin,owner)
    assert.equal(actual.output,undefined)
    assert.equal(binding(m.snapshot()).kind,'uninitialized')
  }
  const publicResult={trace:actual.trace.map(([,v])=>v),...(actual.output?{latest:actual.output.value}:{reason:actual.rejection})}
  assert.deepEqual(publicResult,native(text,mode))
  assert.throws(()=>createLinkedModuleStepper(envelope,{fixtureReplies:[]}),/does not admit fixture replies/)
  const escaped=structuredClone(envelope)
  escaped.modules.find(e=>e.url===owner).steps.find(s=>s[0]==='promise-owned-thenable-await')[2][1].push(['escape',1])
  assert.throws(()=>createLinkedModuleStepper(escaped),/Invalid linked owned thenable binding/)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(rows))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,port).result,actual)
  histories.push({actual,envelope,witness})
}
const [,before,,sameReason]=histories
assert.equal(before.actual.rejection,sameReason.actual.rejection)
assert.equal(before.actual.rejectionOrigin,sameReason.actual.rejectionOrigin)
assert.notDeepEqual(before.actual.trace,sameReason.actual.trace)
assert.throws(()=>replayLinkedModulePrefix(sameReason.envelope,{...sameReason.witness,prefix:before.witness.prefix},port),/prefix mismatch/)
console.log('5 actual thenable source/reducer/Node projections, including two distinct orderings of equal rejection42')
