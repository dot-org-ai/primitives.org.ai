import assert from 'node:assert/strict'

// Finite independent strict-source model; values are explicit descriptors, not
// executable JS source. A Reference is ephemeral and never enters a variable.
export function evalReceiverTape(tape, fault) {
  const handles=new Map(), own=new Map(), bindings=new Map(), log=[], publicTrace=[]
  const reference=(base,key)=>({base,key})
  const getValue=ref=>own.get(ref.base).get(ref.key)
  for(const [tag,id,key,data,arg] of tape) {
    if(tag==='fn') handles.set(id,Object.freeze({id,field:key,captured:data}))
    else if(tag==='object') own.set(id,new Map())
    else if(tag==='prop') own.get(id).set(key,data)
    else if(tag==='extract') {
      const ref=reference(key,data)
      bindings.set(id,fault==='retain-extracted-receiver'?ref:getValue(ref))
    } else {
      assert(['member','bare'].includes(tag))
      const raw=tag==='member'?reference(id,key):bindings.get(id)
      const ref=typeof raw==='object'?raw:undefined
      const name=ref?getValue(ref):raw
      const receiver=ref&&fault!=='drop-member-receiver'?ref.base:undefined
      const fn=handles.get(name)
      assert(fn)
      const n=tag==='member'?arg:key
      log.push(['call',fn.id,receiver,n])
      const usesReceiver=fn.field!==null&&(!Array.isArray(n)||n[0]<n[1])
      if(usesReceiver&&receiver===undefined) {
        log.push(['throw','TypeError'])
        publicTrace.push('TypeError')
      } else {
        const property=usesReceiver?own.get(receiver).get(fn.field):0
        if(usesReceiver) log.push(['this-read',receiver,fn.field,property])
        const r=fn.captured+(Array.isArray(n)?fn.field!==null&&!usesReceiver?n[0]:n[0]+n[1]:n)+property
        log.push(['return',r])
        publicTrace.push(r)
      }
    }
  }
  return {publicTrace,log}
}
export function receiverControls() {
  const tape=[['fn','add','bias',4],['fn','plain',null,4],['object','left'],['object','right'],
    ['prop','left','bias',7],['prop','right','bias',11],['prop','left','f','add'],['prop','right','f','add'],
    ['member','left','f',null,2],['member','right','f',null,2],['extract','f','left','f'],
    ['prop','left','f','plain'],['bare','f',2],['member','left','f',null,2],['extract','g','left','f'],['bare','g',2]]
  const captured=4
  function add(n) {return captured+n+this.bias}
  function plain(n) {return captured+n}
  const left={bias:7,f:add}, right={bias:11,f:add}
  const expected=[left.f(2),right.f(2)]
  const f=left.f
  left.f=plain
  try {expected.push(f(2))} catch(e) {expected.push(e.name)}
  const g=left.f
  expected.push(left.f(2),g(2))
  assert.deepEqual(evalReceiverTape(tape).publicTrace,expected)
  for(const fault of ['retain-extracted-receiver','drop-member-receiver'])
    assert.notDeepEqual(evalReceiverTape(tape,fault).publicTrace,expected)
  const equal=tape.map(op=>op[0]==='prop'&&op[1]==='right'&&op[2]==='bias'?[...op.slice(0,3),7]:op)
  const retarget=equal.map((op,i)=>i===8?['member','right','f',null,2]:op)
  assert.deepEqual(evalReceiverTape(equal).publicTrace,evalReceiverTape(retarget).publicTrace)
  assert.notDeepEqual(evalReceiverTape(equal).log,evalReceiverTape(retarget).log)
}
if(process.argv[1]?.endsWith('/reference-receiver-source-model.mjs')) {
  receiverControls()
  console.log('5 native outcomes; retained/dropped receiver mutants refused; equal result masks genuine receiver difference')
}
