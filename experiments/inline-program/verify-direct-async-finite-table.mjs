import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
// A finite-domain certificate checks reported scalar projections only.
// It is not evidence of origin, identity, or authority without the live bridge.
function verify(table){
 assert.equal(table.format,'finite-direct-async-projection/1')
 assert.equal(table.scope,'d044e387 known pair; left 0-9 or reject, right 0-9')
 assert.equal(table.checked.length,110)
 const entries=new Map(table.checked.map(row=>[JSON.stringify([row.left,row.right]),row]))
 assert.equal(entries.size,110)
 for(const left of [null,0,1,2,3,4,5,6,7,8,9])for(let right=0;right<10;right++){
  const a=left===null?'reject':left>=3?'argument':'reply'
  const b=right>=5?'argument':'reply'
  assert.deepEqual(entries.get(JSON.stringify([left,right])),{
   left,right,leftBranch:a,rightBranch:b,
   leftProjection:a==='reject'?null:a==='argument'?10:17+left,
   rightProjection:b==='argument'?26:12+right,status:a==='reject'?'FixtureRejection':'ok',
  })
 }
}
const table=JSON.parse(readFileSync(process.argv[2],'utf8').split('\n')[0])
verify(table)
for(const change of [
 t=>{t.checked[0].leftProjection=0},
 t=>{t.checked[100].status='ok'},
 t=>{t.checked[20].right=t.checked[21].right},
 t=>{t.checked[99].leftBranch='reply'},
]){const bad=structuredClone(table);change(bad);assert.throws(()=>verify(bad))}
console.log('110 finite projection rows; 4 invalid certificate mutants rejected')
