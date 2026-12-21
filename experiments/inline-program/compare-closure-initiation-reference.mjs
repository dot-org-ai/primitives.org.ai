import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { interpret } from './closure-source-reference.mjs'
import {parseClosureSource} from './closure-source-parser.mjs'

const root = join(resolve(process.argv[2] ?? ''), 'experiments/durable-follow-up')
const load = file => import(pathToFileURL(join(root,file)).href)
const {compileNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {createLinkedModuleStepper}=await load('linked-module-envelope.mjs')
const owner='./producer.mjs', entry='./entry.mjs'
const publication={module:entry,export:'latest',type:'number',cell:entry+':latest'}
let comparisons=0
for(const fixture of ['direct-graph','mixed-graph']) {
  const folder=join(root,'lexical-callable-fixtures',fixture)
  const sources=Object.fromEntries(['entry','producer','barrel','side'].map(name=>[
    './'+name+'.mjs',readFileSync(join(folder,name+'.mjs'),'utf8'),
  ]))
  // Compute the mixed fixture's sibling marker using a distinct source-model invocation.
  const sync = fixture==='mixed-graph' ? interpret([['return','x']],[],'',{capture:3,markers:[],reportCapture:true}) : null
  if(sync) assert.deepEqual([sync.output,sync.capture,sync.requests],[3,3,[]])
  for(const fulfilled of [true,false]){
    assert.equal(sources[owner].split('pause(1)').length,2)
    const text={...sources,[owner]:sources[owner].replace('pause(1)',fulfilled?'pause(1)':'pause(0)')}
    const {envelope}=compileNamespaceSourceMapping(text,entry)
    const machine=createLinkedModuleStepper(envelope,{exportRead:publication})
    const parsed=parseClosureSource(text[owner])
    const model=interpret(parsed.body,
      [{site:1,occurrence:1,fulfilled}], '', {...parsed,markers:[parsed.initial,sync?.output??3],reportCapture:true})
    const start=machine.step(), body=machine.step(), caller=machine.step()
    assert.deepEqual([start.job.kind,body.job.kind,caller.job.kind],
      ['start','resume-async-closure','resume-async-closure-caller'])
    assert.deepEqual(body.after.capturedParameters.map(x=>x.value),[model.capture])
    assert.equal(body.after.cells.find(x=>x.id===publication.cell).contents.kind,'uninitialized')
    const result=machine.result()
    assert.equal(result.output?.value,model.output)
    const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',join(folder,'native.mjs'),fulfilled?'resolve':'reject'],
      {timeout:2500,maxBuffer:8192,env:{PATH:process.env.PATH}}))
    const pending=start.signals.filter(x=>x.kind==='observe').map(x=>x.value.value)
    assert.deepEqual(pending,model.checkpoints[0])
    assert.deepEqual(result.trace.map(([,value])=>value),model.observed)
    // Native rejects with the fixture string; target direct profile only exposes the rejection disposition.
    assert.deepEqual(native,{pending,trace:model.observed,...(model.completion.kind==='return'?{latest:model.output}:{reason:'fixture'})})
    comparisons++
  }
}
{
  const body=[['await','ignored',1],['set','x',['+','x','delta']],['return','x']]
  assert.throws(()=>interpret(body,[{site:1,occurrence:2,fulfilled:true}]),/Unexpected modeled await/)
  // Dropping the await would not exercise reply/phase ownership and is detected by the oracle.
  assert.throws(()=>interpret(body.slice(1),[{site:1,occurrence:1,fulfilled:true}]),/Unconsumed modeled reply/)
  assert.equal(interpret(body,[{site:1,occurrence:1,fulfilled:true}],'',{capture:3,argument:9}).output,12)
  assert.equal(interpret(body,[{site:1,occurrence:1,fulfilled:true}],'',{capture:7,argument:9}).output,16)
}
console.log(`${comparisons} direct/mixed source-model/target/native triples; phase, capture, and stale/omitted await controls passed`)
