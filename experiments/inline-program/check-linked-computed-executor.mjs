import {executorRelation} from './check-executor-v-thenable-source.mjs'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'

const id=n=>'./'+n+'.mjs',entry=id('entry'),owner=id('owner'),sibling=id('sibling')
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/computed-executor/',dir)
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
function sourceProjection(text){
  const executors=[...text.matchAll(/new Promise\(\(resolve, reject\) => \{([\s\S]+?)\}\)\.then/g)]
  assert.equal(executors.length,2)
  return executors.map(([,body])=>executorRelation(body.trim().split('\n').map(line=>{
    const m=/^(?:(observe|resolve|reject)\((\d+)\)|((?:throw)) (\d+));$/.exec(line.trim())
    assert(m)
    return [m[1]??m[3],Number(m[2]??m[4])]
  })))
}
const histories=[]
for(const [fixture,variant] of [['fulfilled',null],['before',null],['reject',null],['any',null],['fulfilled','zero'],['reject','equal42']]){
  const text=Object.fromEntries([entry,owner,sibling].map(n=>[n,readFileSync(new URL(fixture+'/'+n.slice(2),base),'utf8')]))
  if(variant==='zero')text[owner]=text[owner].replace('resolve(7)','resolve(0)')
  if(variant==='equal42')text[owner]=text[owner].replace('reject(43)','reject(42)')
  const actualModel=sourceProjection(text[owner])
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(text,entry,{asyncDag:'computed-aggregate-dag'}))
  const m=createLinkedModuleStepper(envelope,port),rows=[]
  for(let s;(s=m.step());)rows.push(s)
  const boot=rows[0], actual=m.result(), terminal=fixture==='any'?21:
    actualModel[0].settlement.value+(actualModel[0].settlement.fulfilled?1:0)
  assert.deepEqual(boot.signals.map(s=>s.value.value),[1,...actualModel.flatMap(x=>x.observations),2])
  assert.deepEqual(boot.transitions.filter(t=>t[0]==='computed-executor-settle').map(t=>t.slice(2)),
    actualModel.map(({settlement:{fulfilled,value}},i)=>[i,fulfilled,value]))
  assert.deepEqual(boot.after.queue.map(j=>j.kind),['computed-aggregate-then','computed-aggregate-then','then'])
  assert.equal(boot.after.cells.find(c=>c.id===owner+':result').contents.kind,'uninitialized')
  assert.equal(actual.output.value,terminal)
  assert.deepEqual({trace:actual.trace.map(([,x])=>x),latest:terminal},native(text,fixture))
  const bad={...text,[owner]:text[owner].replace('observe(3)','observe(reject)')}
  assert.throws(()=>compileStaticGraph(bad,entry,{asyncDag:'computed-aggregate-dag'}),/Expected scalar or owned this.value/)
  const recipe=structuredClone(envelope)
  recipe.modules.find(m=>m.url===owner).steps.find(s=>s[0]==='promise-computed-aggregate-bind')[2][0][1]=[['observe',3]]
  assert.throws(()=>createLinkedModuleStepper(recipe,port),/Invalid linked computed aggregate binding/)
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(rows))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,port).result,actual)
  histories.push({actual,envelope,witness})
}
const [,throwBefore,,,,rejectBefore]=histories
assert.equal(throwBefore.actual.output.value,rejectBefore.actual.output.value)
assert.notDeepEqual(throwBefore.actual.trace,rejectBefore.actual.trace)
assert.throws(()=>replayLinkedModulePrefix(rejectBefore.envelope,{...rejectBefore.witness,prefix:throwBefore.witness.prefix},port),/prefix mismatch/)
console.log('6 actual constructor/source/Node histories, same scalar42 different throw-before or reject-first timing')
