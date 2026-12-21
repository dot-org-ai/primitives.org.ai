import assert from 'node:assert/strict'

// Simple authored source relation, separate from target opcodes. Addresses are
// opaque model cells; private own slots are not lexical parent environments.
export function sourceFrameEvaluator(cells, declarations, operations, fault) {
  const store=new Map(cells.map(([id,value])=>[id,{value}]))
  const calls=new Map(declarations.map(d=>[d.id,Object.freeze({...d,closure:new Map(d.parent)})]))
  const own=new Map(declarations.map(d=>[d.id,new Map()]))
  const log=[],returned=[]
  function get(id) {assert(store.has(id),'unbound cell'); return store.get(id).value}
  function put(id,value) {assert(store.has(id),'unbound cell'); store.get(id).value=value}
  function evaluate(node,frame,callee) {
    if(typeof node==='number') return node
    const [rule,a,b,c]=node
    if(rule==='name') {
      if(frame.has(a)) {
        log.push(['parameter',callee.id,a])
        return frame.get(a)
      }
      const id=callee.closure.get(a)
      assert(id!==undefined,'outside lexical scope')
      log.push(['captured',callee.id,a,id])
      return fault==='snapshotted-parent'?cells.find(([x])=>x===id)[1]:get(id)
    }
    if(rule==='field') {
      assert.equal(a,callee.id,'outside lexical defining-name scope')
      const value=own.get(callee.id).get(b)
      log.push(['owned-read',callee.id,b,value])
      return value
    }
    if(rule==='lt') return evaluate(a,frame,callee)<evaluate(b,frame,callee)
    if(rule==='select') return evaluate(evaluate(a,frame,callee)?b:c,frame,callee)
    if(rule==='add'||rule==='sub') {
      let l,r
      if(fault==='right-first'){r=evaluate(b,frame,callee);l=evaluate(a,frame,callee)}
      else {l=evaluate(a,frame,callee);r=evaluate(b,frame,callee)}
      assert(Number.isSafeInteger(l)&&Number.isSafeInteger(r))
      const out=rule==='add'?l+r:l-r
      assert(Number.isSafeInteger(out))
      return out
    }
    assert.fail('outside admitted rules')
  }
  for(const [op,id,value,slotValue] of operations) {
    if(op==='assign') put(id,value)
    else if(op==='own') {
      own.get(id).set(value,slotValue)
      log.push(['own',id,value,slotValue])
    } else if(op==='call') {
      const callee=calls.get(id)
      assert(callee&&callee.formals.length===value.length)
      const frame=new Map(callee.formals.map((name,i)=>[name,value[i]]))
      log.push(['call',id,...value])
      returned.push(evaluate(callee.body,frame,callee))
    } else assert.fail('unsupported operation')
  }
  return {returned,log}
}
export function frameControls() {
  const cells=[['a:base',4],['b:base',4]]
  const decls=[{id:'a',formals:['x','y'],parent:[['base','a:base']],body:['add',['sub',['name','x'],['name','y']],['name','base']]},
    {id:'b',formals:['x','y'],parent:[['base','b:base']],body:['add',['sub',['name','x'],['name','y']],['name','base']]}]
  let a=4,b=4
  const nativeA=(x,y)=>(x-y)+a, nativeB=(x,y)=>(x-y)+b
  const expected=[nativeA(8,3),nativeB(8,3)]
  nativeA.base=100
  a=6
  expected.push(nativeA(8,3),nativeB(8,3))
  const ops=[['call','a',[8,3]],['call','b',[8,3]],['own','a','base',100],['assign','a:base',6],['call','a',[8,3]],['call','b',[8,3]]]
  const actual=sourceFrameEvaluator(cells,decls,ops)
  assert.deepEqual(actual.returned,expected)
  const reverse=sourceFrameEvaluator(cells,decls,ops,'right-first')
  assert.deepEqual(reverse.returned,expected)
  assert.notDeepEqual(reverse.log,actual.log)
  const stale=sourceFrameEvaluator(cells,decls,ops,'snapshotted-parent')
  assert.notDeepEqual(stale.returned,expected)
  assert.throws(()=>sourceFrameEvaluator(cells,[{...decls[0],body:['name','ambient']}],[ops[0]]),/outside lexical scope/)
}
if(process.argv[1]?.endsWith('/callable-frame-source-model.mjs')) {
  frameControls()
  console.log('4 native returns; reversed evaluation log and stale closure mutants distinguished; ambient name refused')
}
