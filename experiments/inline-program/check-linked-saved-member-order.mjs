import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {nativeRow,validateRow} from './check-saved-member-order-table.mjs'

const dir=pathToFileURL(resolve(process.argv[2],'experiments/durable-follow-up')+'/')
const {compileStaticGraph}=await import(new URL('static-esm-graph.mjs',dir))
const {createLinkedModuleStepper,lowerLinkedModuleEnvelope,replayLinkedModulePrefix,linkedReplayWitnessFormat}=await import(new URL('linked-module-envelope.mjs',dir))
const src=f=>readFileSync(new URL('lexical-callable-fixtures/owned-record/reference-arguments/'+f+'.mjs',dir),'utf8')
const entry='./entry.mjs', read={exportRead:{module:entry,export:'latest',type:'number',cell:entry+':latest'}}
const alternate=src('equal').replace('owner.run = old;', 'owner.run = replacement;').replace('(owner.run = replacement,','(owner.run = old,')
const names={old:'old',replacement:'new'}
const runs=[]
for(const text of [src('distinct'),src('equal'),src('noncallable'),alternate]) {
  const installed=/^owner\.run = (old|replacement);/m.exec(text)[1]
  const mutation=/observe\(owner\.run\(\(owner\.run = (old|replacement), (owner\.first|1)\), (owner\.second|2)\)\)/.exec(text)
  assert(mutation)
  const replacement=mutation[1]
  const initial=/o\.run = [0-9]+;/.test(text)?'scalar':names[installed]
  const source=nativeRow(initial,names[replacement],false)
  validateRow(source)
  const envelope=lowerLinkedModuleEnvelope(compileStaticGraph({[entry]:text},entry,{ownedRecords:'reference-arguments'}))
  const m=createLinkedModuleStepper(envelope,read),prefix=[]
  for(let r;(r=m.step());) prefix.push(r)
  const out=m.result()
  const events=prefix.flatMap(x=>x.signals).filter(s=>['owned-member-reference','owned-argument-install','owned-argument-read','owned-method-throw'].includes(s.kind)||
    s.kind==='owned-ordinary-frame'&&s.event[0]==='enter')
  const ref=events[0], install=events[1]
  assert.equal(ref.kind,'owned-member-reference')
  assert.equal(install.kind,'owned-argument-install')
  if(source.error) {
    assert.equal(ref.target,null)
    assert.deepEqual(events.slice(2).map(s=>s.kind),['owned-method-throw'])
    assert.equal(events[2].error,source.error)
    assert.equal(out.output,undefined)
    assert.deepEqual(out.trace,[])
  } else {
    assert.equal(source.log.at(-1)[1],names[installed])
    assert.deepEqual(events.slice(2,4).map(s=>s.key),['first','second'])
    assert.equal(events[4].event[1],entry+':'+installed)
    assert.equal(events[8].event[1],entry+':'+replacement)
    assert.equal(ref.receiver,events[5].receiver)
    assert.equal(install.target,events[5].target)
    assert.notEqual(ref.target,install.target)
    const entries=[...text.matchAll(/\(f => \{ f.extra = ([0-9]+); \}\)\((old|replacement)\);/g)]
    const base=Object.fromEntries(entries.map(e=>[e[2],Number(e[1])]))
    assert.deepEqual(out.trace.map(([,v])=>v),[1+2+5+base[installed]])
    assert.equal(out.output.value,1+2+5+base[replacement])
  }
  const witness={format:linkedReplayWitnessFormat,envelope,prefix:JSON.parse(JSON.stringify(prefix))}
  assert.deepEqual(replayLinkedModulePrefix(envelope,witness,read).result,out)
  runs.push({out,witness})
}
assert.deepEqual(runs[1].out,runs[3].out)
assert.throws(()=>replayLinkedModulePrefix(runs[3].witness.envelope,{...runs[3].witness,prefix:runs[1].witness.prefix},read),/prefix mismatch/)
console.log('4 linked saved-member projections, including genuine equal-result opposite target ordering')
