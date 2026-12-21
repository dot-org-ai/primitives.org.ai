import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

// Projection for a closed, acyclic subtree with one authored dependency await.
// Cache identity is for one pending/evaluated subtree, not one import Promise.
export function subtreeProjection(fails){
  return {trace:fails?['dependency:start','dependency:resume']:['dependency:start','dependency:resume','target:body'],
    importerOutcomes:Array(3).fill(fails?'rejected':'fulfilled'),
    targetBodyRuns:fails?0:1, dependencyRuns:1, unrelatedRuns:0}
}

async function run(fails){
  const dir=mkdtempSync(join(tmpdir(),'owned-transitive-import-'))
  try {
    const sources={
      'left.mjs':`export function request(){return import('./target.mjs')}`,
      'right.mjs':`export function request(){return import('./target.mjs')}`,
      'target.mjs':`import {value} from './dependency.mjs';globalThis.proofSubtree.push('target:body');export const result=value+1;`,
      'dependency.mjs':`globalThis.proofSubtree.push('dependency:start');await Promise.resolve().then(()=>globalThis.proofSubtree.push('dependency:resume')); ${fails?"throw new Error('dependency failure');":""} export const value=8;`,
      'unrelated.mjs':`globalThis.proofSubtree.push('unrelated:body');`,
    }
    for(const [name,text] of Object.entries(sources))writeFileSync(join(dir,name),text)
    const file=n=>pathToFileURL(join(dir,n))
    const [left,right]=await Promise.all([import(file('left.mjs')),import(file('right.mjs'))])
    globalThis.proofSubtree=[]
    const expected=subtreeProjection(fails)
    const first=left.request(),second=right.request()
    assert.notEqual(first,second)
    const initial=await Promise.allSettled([first,second])
    const third=left.request()
    assert.notEqual(third,first)
    const results=[...initial,...await Promise.allSettled([third])]
    assert.deepEqual(globalThis.proofSubtree,expected.trace)
    assert.deepEqual(results.map(r=>r.status),expected.importerOutcomes,'importer completion + cache replay')
    const values=results.map(r=>fails?r.reason:r.value)
    assert(values.every(value=>Object.is(value,values[0])))
    if(fails) {
      const dependency=await Promise.allSettled([import(file('dependency.mjs'))])
      assert.equal(dependency[0].status,'rejected')
      assert.equal(dependency[0].reason,values[0])
    }else assert(values.every(ns=>ns.result===9))
    assert.deepEqual(globalThis.proofSubtree,expected.trace)
  } finally {delete globalThis.proofSubtree;rmSync(dir,{recursive:true,force:true})}
}

if(process.argv[1]?.endsWith('/check-transitive-intrinsic-import-source.mjs')){
  for(const fails of [false,true]){
    await run(fails)
    console.log('authored transitive intrinsic source: '+(fails?'dependency failure cache':'success cache'))
  }
}
