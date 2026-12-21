import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

export function targetClasses(fails) {
  const ids=['left','right','left','right']
  return {results:ids.map(a=>ids.map(b=>fails||a===b)),
    status:ids.map(()=>fails?'rejected':'fulfilled')}
}
async function authored(fails){
  const dir=mkdtempSync(join(tmpdir(),'authored-shared-targets-'))
  try{
    const dependency=(which,fails)=>`events.push('${which}:start');await Promise.resolve().then(()=>events.push('${which}:finish')); ${fails?"throw new Error('equal message');":""} export const source=8;`
    const child=(which,base)=>`import {source} from './${base}.mjs';events.push('${which}:body');export const value=source+1;`
    const sources={
      'base.mjs':dependency('base',fails),
      'other-base.mjs':dependency('other-base',true),
      'left.mjs':child('left','base'),
      'right.mjs':child('right','base'),
      'other.mjs':child('other','other-base'),
      'unused.mjs':`events.push('unused:body');`,
    }
    for(const [name,text] of Object.entries(sources))writeFileSync(join(dir,name),text)
    const request=id=>import(pathToFileURL(join(dir,id+'.mjs')))
    globalThis.events=[]
    const first=[request('left'),request('right')]
    const firstResults=await Promise.allSettled(first)
    const late=[request('left'),request('right')]
    const results=[...firstResults,...await Promise.allSettled(late)]
    const promises=[...first,...late], model=targetClasses(fails)
    const actual={status:results.map(r=>r.status),trace:[...globalThis.events]}
    assert.equal(new Set(promises).size,4)
    assert.deepEqual(actual.trace.slice(0,2),['base:start','base:finish'])
    assert.deepEqual(actual.trace.slice(2).sort(),fails?[]:['left:body','right:body'],JSON.stringify(actual))
    assert.deepEqual(actual.status,model.status,JSON.stringify(actual))
    const values=results.map(r=>fails?r.reason:r.value)
    assert.deepEqual(values.map(a=>values.map(b=>Object.is(a,b))),model.results)
    if(fails){
      const [base,other]=await Promise.allSettled([request('base'),request('other')])
      assert.equal(base.status,'rejected')
      assert.equal(base.reason,values[0])
      assert.equal(other.status,'rejected')
      assert.equal(other.reason.message,values[0].message)
      assert.notEqual(other.reason,values[0])
      assert.deepEqual(globalThis.events,['base:start','base:finish','other-base:start','other-base:finish'])
    }else assert.deepEqual(values.map(ns=>ns.value),[9,9,9,9])
    return actual
  }finally{delete globalThis.events;rmSync(dir,{recursive:true,force:true})}
}
if(process.argv[1]?.endsWith('/check-shared-deferred-targets-source.mjs')){
  for(const fails of [false,true])console.log(JSON.stringify(await authored(fails)))
}
