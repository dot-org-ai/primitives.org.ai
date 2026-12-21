import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
function reported(path,prefix){
 const lines=readFileSync(path,'utf8').split('\n').filter(line=>line.startsWith(prefix+' '))
 assert.equal(lines.length,1)
 return JSON.parse(lines[0].slice(prefix.length+1))
}
const expected=reported(process.argv[2],'INDEPENDENT_ASYNC_PROJECTION')
const measured=reported(process.argv[3],'ACTUAL_ASYNC_WIRE_PROJECTION')
assert.deepEqual(measured,expected)
assert.deepEqual(measured.map(row=>row.latest),[10,18,undefined])
console.log('Three actual wire observations exactly match independent source projections')
