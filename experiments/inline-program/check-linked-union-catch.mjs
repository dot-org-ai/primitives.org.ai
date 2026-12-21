import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const base=new URL('lexical-callable-fixtures/owned-record/array-loop-union-completion/',dir)
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {describeLinkedModuleCapability,createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const entry='./entry.mjs'
const compile=code=>lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:code},entry,{ownedRecords:'owned-union-catch'}))
const port={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const recordKey=entry+':record'
function model(code){
  const rows=/const rows = \[([\d, ]+)\]/.exec(code)[1].split(',').map(Number)
  const awaited=/await \((item === [^\n]+)\);/.exec(code)[1]
  const selectors=[...awaited.matchAll(/item === (\d+) \? Promise.reject\((0|record|first|second)\) : /g)]
  const tail=/Promise.reject\((0|record|first|second)\)$/.exec(awaited)[1]
  const domain={0:'number',record:'record',first:'symbol',second:'symbol'}
  const atom=id=>id==='0'?0:{kind:'opaque-owned-'+domain[id],identity:entry+':'+id}
  const symbolCells=[...code.matchAll(/const (first|second) = Symbol\('/g)].map(m=>entry+':'+m[1])
  const table=new Map([...code.matchAll(/\[(first|second)\]: (\d+)/g)].map(m=>[m[1],Number(m[2])]))
  const byRow=rows.map(row=>selectors.find(m=>Number(m[1])===row)?.[2]??tail)
  assert(selectors.every(m=>rows.includes(Number(m[1]))))
  const domains=[...new Set(byRow.map(id=>domain[id]))].sort()
  const values=[],trace=[]
  for(const [i,id] of byRow.entries()){
    values.push(atom(id));trace.push(rows[i])
    const block=new RegExp('if \\(reason === '+id+'\\)\\s*(\\{[^}]+\\}|observe\\(table\\[reason\\]\\);)').exec(code)?.[1]
    if(block){
      if(id==='0')trace.push(Number(/observe\((\d+)\)/.exec(block)[1]))
      else if(id==='record'){assert(block.includes('observe(reason.value)'));trace.push(Number(/const record = \{ value: (\d+) \}/.exec(code)[1]))}
      else {assert(block.includes('observe(table[reason])'));trace.push(table.get(id))}
    }
    trace.push(70,71)
    if(!block?.includes('continue'))return {values,trace,domains,symbolCells}
  }
  throw Error('fixture should rethrow')
}
const runs=[]
for(const fixture of ['triple','pair','alternate']){
  let code=readFileSync(new URL((fixture==='alternate'?'triple':fixture)+'/emitted/entry.mjs',base),'utf8')
  if(fixture==='alternate')code=code.replace('Promise.reject(second)','Promise.reject(first)')
    .replace('reason === second','reason === first').replace('[first]: 27, [second]: 29','[first]: 29, [second]: 27')
  const expected=model(code), envelope=compile(code), shape=describeLinkedModuleCapability(envelope).ownedComposition
  assert.deepEqual(shape.completionDomains,expected.domains)
  assert.deepEqual(shape.ownedSymbolCompletionCells??[],expected.symbolCells)
  assert.deepEqual(shape.ownedRecordCompletionCells,[recordKey])
  const m=createLinkedModuleStepper(envelope,port),steps=[]
  for(let step;(step=m.step());)steps.push(step)
  const result=m.result(),signals=steps.flatMap(s=>s.signals)
  if(fixture==='pair')assert(!steps.some(s=>s.after.cells.some(c=>c.contents?.kind==='opaque-owned-symbol')))
  assert.deepEqual(steps.filter(s=>s.after.ownedLoop?.catcher).map(s=>s.after.ownedLoop.catcher.bound),expected.values)
  assert.deepEqual(signals.filter(s=>s.kind==='owned-loop-propagate-rejection').map(s=>s.value),[expected.values.at(-1)])
  assert.deepEqual(result.trace.map(([,v])=>v),expected.trace)
  assert.deepEqual(result.rejection,{kind:expected.values.at(-1).kind})
  assert.equal(result.output,undefined)
  const tmp=mkdtempSync(join('/tmp','esm-union-catch-'))
  try{
    writeFileSync(join(tmp,'entry.mjs'),code.replace('for (const item of rows)',
      'globalThis.capture({ record,'+(fixture==='pair'?'':'first, second')+' });\nfor (const item of rows)'))
    writeFileSync(join(tmp,'observe.mjs'),"const trace=[],ids=new Map;globalThis.observe=v=>trace.push(v);globalThis.capture=xs=>{for(const [k,v] of Object.entries(xs))ids.set(v,k)};try{await import('./entry.mjs')}catch(e){console.log(JSON.stringify({trace,id:ids.get(e)}))}")
    const native=JSON.parse(execFileSync('node',['--max-old-space-size=32',join(tmp,'observe.mjs')],{timeout:2000,maxBuffer:8192}))
    assert.deepEqual(native,{trace:expected.trace,id:expected.values.at(-1).identity.split(':').at(-1)})
  }finally{rmSync(tmp,{recursive:true,force:true})}
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(steps))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,port).result,result)
  assert.throws(()=>compile(code.replace('item === 5','item === 99')),/Invalid bounded owned async/)
  runs.push({result,witness,envelope})
}
const [a,,b]=runs
assert.deepEqual(a.result,b.result)
assert.throws(()=>replayLinkedModulePrefix(b.envelope,{...b.witness,prefix:a.witness.prefix},port),/mismatch/i)
console.log('3 genuine linked/native tapes; independently inferred reachable own domains and equal-output alternative Symbol')
