import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

export function classArrayValue(value,hole){
  assert(Number.isSafeInteger(value)&&value>=0&&value<=9999)
  const second=value+3
  return {raw:hole?[value,undefined]:[value],total:2*value+second+(hole?2:1)}
}
const initial={phase:'unstarted',cell:null,exports:null,calls:0}
function step(s,[kind,owner,value,hole]){
  const assertOwner=(wanted,phase)=>assert(owner===wanted&&s.phase===phase,'wrong occurrence owner/phase')
  if(kind==='start'){assertOwner('source','unstarted');return {...s,phase:'awaiting'}}
  if(kind==='settle'||kind==='reject'){
    assertOwner('source','awaiting');assert(Number.isSafeInteger(value)&&value>=0&&value<=9999)
    return kind==='reject'?{...s,phase:'failure',reason:value}:{...s,phase:'ready',cell:value}
  }
  if(kind==='release'){assertOwner('source','ready');return {...s,phase:'released'}}
  if(kind==='consumer'){
    assertOwner('consumer','released')
    return {...s,phase:'done',calls:1,exports:classArrayValue(s.cell,hole)}
  }
  assert.fail('unknown step')
}
export function checkTlaClassCertificate(tape){
  let state=initial
  for(const {event,after} of tape){
    const expected=step(state,event)
    assert.deepEqual(after,expected)
    assert(expected.calls<=1&&((expected.exports!==null)===(expected.phase==='done')))
    assert(expected.cell!==null||expected.exports===null)
    state=expected
  }
  return state
}
export function generateTlaClassTape(events){let state=initial;return events.map(event=>({event,after:state=step(state,event)}))}
const gate=()=>{
  let open
  const promise=new Promise(r=>{open=r})
  return {open,promise}
}
async function native(value,fails,hole) {
  const dir=mkdtempSync(join(tmpdir(),'authored-class-array-tla-'))
  const release=gate(),entered=gate(),effects=[]
  const source="compositionEffects.push('source:start');compositionEntered();\n"+
    "export const start=await compositionGate.then(value=>{compositionEffects.push('source:resume');"+
    (fails?'throw value;':'return value;')+"});"
  const consumer="import {start} from './state.mjs';\ncompositionEffects.push('consumer:start');\n"+
    "class Point { constructor(x){this.raw=x} }\nfunction pair(a=4,b=a+3){return a+a+b+arguments.length}\n"+
    "const point=new Point(start);\nconst tail="+(hole?'[,]':'[]')+";\n"+
    "export const latest=pair(point.raw,...tail);compositionEffects.push(latest);"
  try {
    for(const [file,text] of [['state.mjs',source],['entry.mjs',consumer]])writeFileSync(join(dir,file),text)
    Object.assign(globalThis,{compositionEffects:effects,compositionEntered:entered.open,compositionGate:release.promise})
    let settled=false
    const result=import(pathToFileURL(join(dir,'entry.mjs'))).then(ns=>{settled=true;return ['ok',ns.latest]},
      e=>{settled=true;return ['error',e]})
    await entered.promise
    await Promise.resolve()
    assert.deepEqual(effects,['source:start'])
    assert.equal(settled,false)
    release.open(value)
    const expected=checkTlaClassCertificate(generateTlaClassTape([['start','source'],[fails?'reject':'settle','source',value],
      ...(fails?[]:[['release','source'],['consumer','consumer',null,hole]])]))
    assert.deepEqual(await result,fails?['error',expected.reason]:['ok',expected.exports.total])
    assert.deepEqual(effects,['source:start','source:resume',...(fails?[]:['consumer:start',expected.exports.total])])
  }finally{
    for(const key of ['compositionEffects','compositionEntered','compositionGate'])delete globalThis[key]
    rmSync(dir,{recursive:true,force:true})
  }
}
if(process.argv[1]?.endsWith('/check-tla-class-array-source.mjs')){
  for(const value of [0,7])for(const fails of [false,true])for(const hole of [false,true])await native(value,fails,hole)
  const prefix=[['start','source']],good=[...prefix,['settle','source',0],['release','source'],['consumer','consumer',null,false]]
  for(const events of [
    [...prefix,['consumer','consumer']], [...prefix,['settle','source',0],['consumer','consumer']], [...prefix,['settle','consumer',0]], [...prefix,['settle','source',false]],
    [...prefix,['settle','source',0],['settle','source',0]], [...prefix,['reject','source',7],['consumer','consumer']],
    [...good,['consumer','consumer',null,false]],
  ])assert.throws(()=>generateTlaClassTape(events))
  const spoof=generateTlaClassTape(good);spoof[1].after.exports=spoof[3].after.exports
  assert.throws(()=>checkTlaClassCertificate(spoof))
  console.log('8 native gated TLA/class-array cases; 8 withheld-publication/owner/type/occurrence counterexamples rejected')
}
