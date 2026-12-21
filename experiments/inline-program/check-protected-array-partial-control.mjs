import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const dir=resolve(process.argv[2],'experiments/durable-follow-up')
const {lowerProtectedArrayLength,runProtectedArrayLength}=
  await import(pathToFileURL(resolve(dir,'portable-array-spread.mjs')))
const test=readFileSync(resolve(dir,'portable-array-spread.test.mjs'),'utf8')
const original=test.match(/array length redefinition deletes higher slots[\s\S]*?const input=`([^\x60]+)`/)[1]
const plan=lowerProtectedArrayLength(original.replace('const a=[1,2,3,4]','const a=[8,11,21,34]'))
for (const writable of [true,false]) {
  const a=[8,11,21,34]
  Object.defineProperty(a,'1',{configurable:false})
  const outcome=Reflect.defineProperty(a,'length',{value:0,writable})
  assert.equal(outcome,false)
  const stopped=[a.length,1 in a,2 in a,3 in a,Object.getOwnPropertyDescriptor(a,'length').writable]
  let blocked=false
  try { a.length=3 } catch(error) { blocked=error instanceof TypeError }
  const expected=[outcome,false,stopped,blocked,a.length,2 in a,a[1]]
  assert.deepEqual(runProtectedArrayLength(plan,true,writable),expected)
  assert.deepEqual(stopped,[2,true,false,false,writable])
  assert.equal(a[2],undefined)
  assert.equal(a[1],11)
  assert.equal(blocked,!writable)
}
console.log('Partial failure never restores deleted payloads; optional length lock survives failure')
