import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

// A finite operational decision table, not a proof or execution permission.
// Source evaluator uses native strict member calls; expected row checker uses
// only tags/relations, never target implementations or native function identity.
export const domain=['old','new','scalar']
export function nativeRow(initial,replacement,argThrows){
  const log=[]
  const old=function(n) {log.push(['invoke','old',this.level]);return n+this.level}
  const newer=function(n) {log.push(['invoke','new',this.level]);return n+this.level}
  const decode={old,new:newer,scalar:123}
  const recv={level:7}
  Object.defineProperty(recv,'fn',{get(){log.push(['get',initial]);return decode[initial]},configurable:true})
  function argument(){log.push(['argument',replacement]);Object.defineProperty(recv,'fn',{value:decode[replacement]});
    if(argThrows) throw Error('arg');return 5}
  try {return {initial,replacement,argThrows,value:recv.fn(argument()),log}}
  catch(e){return {initial,replacement,argThrows,error:e.message==='arg'?'argument':'TypeError',log}}
}
export function validateRow(row) {
  const {initial,replacement,argThrows}=row
  assert(domain.includes(initial)&&domain.includes(replacement)&&typeof argThrows==='boolean')
  const before=[['get',initial],['argument',replacement]]
  const want={initial,replacement,argThrows,log:before}
  if(argThrows) want.error='argument'
  else if(initial==='scalar') want.error='TypeError'
  else {
    before.push(['invoke',initial,7])
    want.value=12
  }
  assert.deepEqual(row,want)
}
export function validateTable(table){
  assert.equal(table.length,18)
  const seen=new Set()
  for(const row of table){
    validateRow(row)
    const key=JSON.stringify([row.initial,row.replacement,row.argThrows])
    assert(!seen.has(key),'duplicate finite-domain row')
    seen.add(key)
  }
}
if(process.argv[1]?.endsWith('/check-saved-member-order-table.mjs')){
  const table=process.argv[2]?JSON.parse(readFileSync(process.argv[2],'utf8')):
    domain.flatMap(i=>domain.flatMap(r=>[false,true].map(t=>nativeRow(i,r,t))))
  validateTable(table)
  const a=table.find(r=>r.initial==='old'&&r.replacement==='new'&&!r.argThrows)
  const b=table.find(r=>r.initial==='scalar'&&r.replacement==='new'&&!r.argThrows)
  assert.throws(()=>validateRow({...a,log:[...a.log.slice(0,2),['invoke','new',7]]}))
  assert.throws(()=>validateRow({...b,log:b.log.slice(0,1)}))
  assert.throws(()=>validateTable([...table.slice(1),table[1]]))
  if(process.env.EMIT_CALL_TABLE==='1') console.log(JSON.stringify(table,null,2))
  else console.log('18 finite native rows verified; relookup, early IsCallable and duplicated-domain mutants rejected')
}
