import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { interpret } from './closure-source-reference.mjs'
import {parseClosureSource} from './closure-source-parser.mjs'

const root = join(resolve(process.argv[2] ?? ''), 'experiments/durable-follow-up')
const load = file => import(pathToFileURL(join(root,file)).href)
const {compileNamespaceSourceMapping}=await load('linked-source-manifest.mjs')
const {createLinkedModuleStepper}=await load('linked-module-envelope.mjs')
const owner='./producer.mjs', entry='./entry.mjs'
const next=['let','next',['+','delta',1]], awaited=['await','reply',1]
const finish=['return',['+','x','next']]
const cases=[
  ['loop-finally','break',false,[2,3,1,4]],
  ['loop-finally','continue',false,[2,3,1,4,5,6]],
  ['normalized','continue',false,[2,1,5]],
  ['normalized','continue',true,[2,1,5]],
]
let admin=0
for (const [fixture,mode,opposite,values] of cases) {
  const cleanup=fixture==='loop-finally'
  const guard=opposite ? ['<','delta','reply'] : ['<','reply','delta']
  const update=['set','next',['+','next',cleanup?'reply':['?',['<','reply',5],4,'reply']]]
  const body=[awaited,['if',guard,[[mode]],[]],update]
  const loop=cleanup ? [['try',body,null,[['await','cleanup',2],['set','next',['+','next','cleanup']]]]] : body
  const replies=values.map((value,i)=>({owner,site:cleanup?i%2+1:1,occurrence:i+1,fulfilled:true,value}))

  const dir=join(root,'lexical-callable-fixtures',fixture)
  const source=Object.fromEntries(['entry','producer','barrel','side'].map(name=>['./'+name+'.mjs',
    readFileSync(join(dir,name+(cleanup&&mode==='continue'&&name==='producer'?'-continue':'')+'.mjs'),'utf8')]))
  if(opposite) {
    const swap='if (reply < delta)'
    assert.equal(source[owner].split(swap).length,2)
    source[owner]=source[owner].replace(swap,'if (delta < reply)')
  }
  const parsed=parseClosureSource(source[owner])
  const expected=interpret(parsed.body,replies,'',{...parsed,markers:[parsed.initial,3]})
  assert.deepEqual(expected,interpret([next,['repeat',3,loop],finish],replies))
  const {envelope}=compileNamespaceSourceMapping(source,entry)
  const machine=createLinkedModuleStepper(envelope,{exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'},fixtureReplies:replies})
  const events=[],checkpoints=[],trace=[]
  let prior=null
  for(let j=0;j<32;j++) {
    const row=machine.step()
    if(!row)break
    assert(j<31,'Target step budget exhausted')
    const {job,signals}=row
    if(job.kind==='deliver-namespace-fixture'){
      checkpoints.push([...trace])
      const frame=prior?.asyncClosureFrames?.find(x=>x.module===owner)
      events.push({site:job.site,occurrence:job.occurrence,iteration:cleanup?frame?.iteration:job.occurrence})
    }else if(!signals.some(s=>s.kind==='observe'))admin++
    trace.push(...signals.filter(s=>s.kind==='observe').map(s=>s.value.value))
    prior=row.after
  }
  assert.deepEqual(events,expected.events)
  assert.deepEqual({checkpoints,trace,latest:machine.result().output.value},{checkpoints:expected.checkpoints,trace:expected.observed,latest:expected.output})
  const isolated=mkdtempSync(join(tmpdir(),'bounded-source-model-'))
  try {
    // Only the four existing vetted fixture modules plus one literal authored guard substitution.
    for(const [file,contents] of Object.entries(source))writeFileSync(join(isolated,file),contents)
    if(cleanup&&mode==='continue')writeFileSync(join(isolated,'entry-continue.mjs'),source[entry])
    const nativeHarness=readFileSync(join(dir,'native.mjs'),'utf8')
    writeFileSync(join(isolated,'native.mjs'),nativeHarness)
    const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',join(isolated,'native.mjs'),mode],
      {timeout:2500,maxBuffer:8192,env:{PATH:process.env.PATH}}))
    assert.deepEqual(native,{checkpoints:expected.checkpoints,trace:expected.observed,latest:expected.output,awaits:replies.length})
  } finally { rmSync(isolated,{recursive:true,force:true}) }
  if(opposite) assert.equal(expected.output,18)
  assert.throws(()=>interpret([next,['repeat',3,loop],finish],[replies[0],{...replies[1],occurrence:1},...replies.slice(2)]),/Unexpected modeled await/)
}
assert(admin>0)
console.log(`${cases.length} loop model/target/native comparisons; ${admin} target administrative steps absent from source projection; stale ordinals refused`)
