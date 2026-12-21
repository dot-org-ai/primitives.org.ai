import {certificate,checkCertificate} from './check-composed-promise-completion.mjs'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'

const id=n=>'./'+n+'.mjs',entry=id('entry'),owner=id('owner'),sibling=id('sibling')
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/mixed-async-promise-phases/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
function native(source){
  const temp=mkdtempSync(join(tmpdir(),'owned-mixed-phase-proof-'))
  try{
    for(const [name,text] of Object.entries(source))writeFileSync(join(temp,name),text)
    writeFileSync(join(temp,'native.mjs'),readFileSync(new URL('native.mjs',base),'utf8'))
    return JSON.parse(execFileSync('node',['--max-old-space-size=32',join(temp,'native.mjs')],
      {timeout:2000,maxBuffer:8192,env:{PATH:process.env.PATH}}))
  }finally{rmSync(temp,{recursive:true,force:true})}
}
const histories=[]
for(const altered of [false,true]){
  const text=Object.fromEntries([entry,owner,sibling].map(n=>[n,readFileSync(new URL(n.slice(2),base),'utf8')]))
  if(altered)text[owner]=text[owner].replace('reject(52)','reject(0)')
  const mode=[...text[owner].matchAll(/return (await )?\{/g)].map(([,awaited])=>awaited?'await':'bare')
  const reasons=[...text[owner].matchAll(/reject\((\d+)\)/g)].map(([,n])=>+n)
  assert.deepEqual(mode,['bare','await'])
  const abstract=mode.map((flavor,i)=>checkCertificate(flavor,certificate(flavor,[
    ['get','callable'],['body'],['observe'],['reject',reasons[i]],['end'],...(i?[['resume']]:[]),['publish']
  ])))
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(text,entry,{asyncDag:'computed-aggregate-dag'}))
  const m=createLinkedModuleStepper(envelope,port),rows=[]
  for(let r;(r=m.step());)rows.push(r)
  const own=s=>s.records.find(x=>x.id===owner)
  assert.deepEqual(own(rows[0].after).computedAsyncCatch,[{inputIndex:1,phase:'await-return'}])
  const adoption=rows.filter(r=>r.job.kind==='computed-async-return-adopt'),resume=rows.filter(r=>r.job.kind==='computed-async-return-resume')
  assert.deepEqual(adoption.map(r=>[r.job.inputIndex,r.signals[0].value.value]),[[0,7],[1,70]])
  assert.deepEqual(resume.map(r=>r.job.inputIndex),[1])
  assert.equal(own(resume[0].after).computedAsyncCatch,undefined)
  assert.deepEqual(own(m.snapshot()).computedAggregate.slots,abstract.map((r,i)=>({
    fulfilled:r.returned.tag==='return',payload:r.returned.value+(i?1:0)})))
  const actual=m.result()
  assert.deepEqual({trace:actual.trace.map(([,v])=>v),latest:actual.output.value},native(text))
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(rows))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,port).result,actual)
  histories.push({actual,envelope,witness})
}
const [a,b]=histories
assert.deepEqual(a.actual,b.actual)
assert.throws(()=>replayLinkedModulePrefix(b.envelope,{...b.witness,prefix:a.witness.prefix},port),/prefix mismatch/)
console.log('2 actual mixed-phase module certificates, identical native/scalar trace hides genuinely changed owned slot')
