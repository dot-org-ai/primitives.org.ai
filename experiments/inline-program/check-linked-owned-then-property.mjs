import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'

const id=n=>'./'+n+'.mjs',entry=id('entry'),owner=id('owner'),sibling=id('sibling')
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-then-property/',dir)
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
for(const [mode,alternate] of [['resolved',false],['before',false],['noncallable',false],['noncallable',true]]){
  const text=Object.fromEntries([entry,owner,sibling].map(n=>[n,readFileSync(new URL(mode+'/'+n.slice(2),base),'utf8')]))
  if(alternate)text[owner]=text[owner].replace('value: 9','value: 7')
  const classOf=(source)=>/^  get then\(\) /m.test(source) ?
    (source.includes('return function(')?'getter-callable':'getter-abrupt'):'own-noncallable'
  const type=classOf(text[owner]), firstValue=Number(/value: (\d+)/.exec(text[owner])[1])
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph(text,entry,{asyncDag:'owned-then-property-dag'}))
  const m=createLinkedModuleStepper(envelope,port), rows=[]
  for(let step;(step=m.step());)rows.push(step)
  const get=rows.flatMap((row,index)=>row.transitions.filter(t=>t[0]==='get-owned-then').map(t=>({index,t})))
  assert.equal(get.length,1);assert.equal(get[0].index,0);assert.equal(get[0].t[1],owner)
  const first=rows[0];const jobs=rows.filter(r=>r.job.kind==='resolve-owned-thenable')
  assert.equal(jobs.length,Number(type==='getter-callable'))
  assert.equal(first.after.cells.find(c=>c.id===owner+':result').contents.kind,'uninitialized')
  const observable=first.signals.filter(s=>s.kind==='observe').map(s=>s.value.value)
  assert.deepEqual(observable,type==='getter-callable'?[1,10,2]:type==='getter-abrupt'?[1,firstValue,2]:[1,2])
  const actual=m.result()
  const exposed={trace:actual.trace.map(([,v])=>v),...(actual.output?{latest:actual.output.value}:{reason:actual.rejection})}
  assert.deepEqual(exposed,native(text,mode))
  if(type==='getter-abrupt'){
    assert.equal(actual.rejectionOrigin,owner)
    assert.equal(actual.output,undefined)
    assert.deepEqual(first.transitions.find(t=>t[0]==='reject-owned-then-get').slice(1),[owner,42])
  }else if(type==='own-noncallable'){
    assert.equal(actual.output.value,firstValue)
    assert(first.transitions.some(t=>t[0]==='fulfill-owned-noncallable-then'))
    const invalid={...text,[owner]:text[owner].replace(/\(await Promise.resolve\((\{value: \d+, then: 0\})\)\)\.value/,'await Promise.resolve($1)')}
    assert.notEqual(invalid[owner],text[owner])
    assert.throws(()=>compileStaticGraph(invalid,entry,{asyncDag:'owned-then-property-dag'}),/Invalid owned then property or projection/)
  }else {
    assert.equal(actual.output.value,firstValue)
    assert.deepEqual(jobs[0].signals.filter(s=>s.kind==='observe').map(s=>s.value.value),[firstValue])
  }
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(rows))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,port).result,actual)
  histories.push({actual,envelope,witness})
}
const [callable,,,noncallable]=histories
assert.equal(callable.actual.output.value,noncallable.actual.output.value)
assert.notDeepEqual(callable.actual.trace,noncallable.actual.trace)
assert.throws(()=>replayLinkedModulePrefix(noncallable.envelope,{...noncallable.witness,prefix:callable.witness.prefix},port),/prefix mismatch/)
console.log('4 actual property/Node projections: same scalar across callable and noncallable route, incompatible exact histories')
