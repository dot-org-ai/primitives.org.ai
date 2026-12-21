import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

// One independent source state per module id, not one per Promise. This
// projection compares identity classes and local evaluation effects, not JS jobs.
export function cacheRelation(ids) {
  const firstSeen=[]
  for(const id of ids)if(!firstSeen.includes(id))firstSeen.push(id)
  return {evaluations:firstSeen,
    equalResults:ids.map(a=>ids.map(b=>a===b)),
    equalPromises:ids.map((_,i)=>ids.map((_,j)=>i===j))}
}

if(process.argv[1]?.endsWith('/check-intrinsic-import-cache-source.mjs')){
  const root=mkdtempSync(join(tmpdir(),'authored-esm-cache-'))
  // Real source top-level intrinsic await. No fetch, eval, or downloaded code.
  const sources={
    'good.mjs':`globalThis.proofImportEvents.push('good:start'); await Promise.resolve(7).then(v=>globalThis.proofImportEvents.push(v)); export const value=7;`,
    'bad.mjs':`globalThis.proofImportEvents.push('bad:start'); await Promise.resolve(7).then(v=>globalThis.proofImportEvents.push(v)); throw new Error('same reason');`,
    'other.mjs':`globalThis.proofImportEvents.push('other:start'); await Promise.resolve(7).then(v=>globalThis.proofImportEvents.push(v)); throw new Error('same reason');`,
    'left.mjs':`export function request(specifier){return import(specifier)}`,
    'right.mjs':`export function request(specifier){return import(specifier)}`,
  }
  try {
    for(const [name,source] of Object.entries(sources))writeFileSync(join(root,name),source)
    const file=name=>pathToFileURL(join(root,name))
    const [left,right]=await Promise.all([import(file('left.mjs')),import(file('right.mjs'))])
    globalThis.proofImportEvents=[]
    const importers=[left,right,left]
    const matrix=values=>values.map(a=>values.map(b=>Object.is(a,b)))
    const goodIds=['good','good','good'], expectedGood=cacheRelation(goodIds)
    const good=[left.request('./good.mjs'),right.request('./good.mjs')]
    assert.notEqual(good[0],good[1])
    const first=await Promise.all(good)
    good.push(left.request('./good.mjs'))
    first.push(await good[2])
    assert.deepEqual(matrix(good),expectedGood.equalPromises)
    assert.deepEqual(matrix(first),expectedGood.equalResults)
    assert.deepEqual(first.map(x=>x.value),[7,7,7])
    assert.deepEqual(globalThis.proofImportEvents,['good:start',7])
    const badIds=['bad','bad','other','bad']
    const bad=badIds.slice(0,3).map((id,i)=>importers[i].request('./'+id+'.mjs'))
    const initial=await Promise.allSettled(bad)
    bad.push(right.request('./bad.mjs'))
    const repeated=(await Promise.allSettled([bad[3]]))[0]
    const outcomes=[...initial,repeated]
    assert.deepEqual(outcomes.map(r=>r.status),badIds.map(()=> 'rejected'),
      'failed-module statuses, in request order (including late repeat)')
    const errors=outcomes.map(x=>x.reason)
    const expectedBad=cacheRelation(badIds)
    assert.deepEqual(matrix(bad),expectedBad.equalPromises)
    assert.deepEqual(matrix(errors),expectedBad.equalResults)
    assert.deepEqual(errors.map(e=>e.message),Array(4).fill('same reason'))
    assert.deepEqual(globalThis.proofImportEvents.filter(x=>typeof x==='string'),
      ['good','bad','other'].map(id=>id+':start'))
    assert.equal(globalThis.proofImportEvents.filter(x=>x===7).length,3)
    console.log('authored native cache controls passed: 3 namespace and 4 failure requests across two importers')
  } finally {delete globalThis.proofImportEvents;rmSync(root,{recursive:true,force:true})}
}
