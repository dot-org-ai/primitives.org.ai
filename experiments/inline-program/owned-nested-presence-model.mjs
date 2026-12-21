import assert from 'node:assert/strict'

export function nestedModel(tape) {
  const objects=[], scope=new Map(), publicTrace=[], presence=[], journal=[]
  function allocate(){return objects.push(new Map())-1}
  const obj=id=>objects[scope.get(id)]
  for (const [op,holder,key,arg] of tape) {
    if(op==='root') scope.set(holder,allocate())
    else if(op==='open') {
      const parent=obj(holder)
      // This is the modeled absent/undefined-or-owned-child idiom, not JS truthiness generally.
      const prior=parent.get(key)
      assert(prior===undefined||prior?.ref!==undefined)
      if(prior===undefined) {
        const id=allocate()
        journal.push(['install',scope.get(holder),key,id,parent.has(key)?'undefined':'missing'])
        parent.set(key,{ref:id})
      }
      scope.set(arg,parent.get(key).ref)
    } else if(op==='child') scope.set(arg,obj(holder).get(key).ref)
    else if(op==='write') {
      obj(holder).set(key,arg)
      journal.push(['scalar',scope.get(holder),key,arg])
    } else if(op==='has') presence.push(obj(holder).has(key))
    else if(op==='read') {
      const value=obj(holder).get(key)
      assert(value?.ref===undefined)
      publicTrace.push(value)
    } else assert.fail('unhandled tape op '+op)
  }
  return {publicTrace,presence,journal,allocated:objects.length}
}
function native(tape){
  const objects=new Map(), publicTrace=[],presence=[]
  for(const [op,id,key,arg] of tape) {
    if(op==='root') objects.set(id,{})
    else if(op==='open') {
      const parent=objects.get(id)
      objects.set(arg,parent[key]||(parent[key]={}))
    } else if(op==='child') objects.set(arg,objects.get(id)[key])
    else if(op==='write') objects.get(id)[key]=arg
    else if(op==='has') presence.push(Object.hasOwn(objects.get(id),key))
    else if(op==='read') publicTrace.push(objects.get(id)[key])
  }
  return {publicTrace,presence}
}
export function controls() {
  const prefix=[['root','main'],['root','other'],
    ['open','main','book','a'],['open','other','book','otherchild'],['write','a','slot',7],['write','otherchild','slot',7]]
  const suffix=[['open','main','book','again'],['read','again','optional'],['has','again','optional'],
    ['write','again','slot',11],['read','a','slot'],['read','otherchild','slot']]
  const absent=[...prefix,...suffix]
  const present=[...prefix,['write','a','optional',undefined],...suffix]
  const results=[absent,present].map(t=>{
    const result=nestedModel(t)
    assert.deepEqual({publicTrace:result.publicTrace,presence:result.presence},native(t))
    assert.equal(result.allocated,4)
    return result
  })
  assert.deepEqual(results[0].publicTrace,results[1].publicTrace)
  assert.deepEqual(results.map(r=>r.presence),[[false],[true]])
  assert.notDeepEqual(results[0].journal,results[1].journal)
  return results
}
if(process.argv[1]?.endsWith('/owned-nested-presence-model.mjs')){
  controls()
  console.log('2 native controls; equal scalar reads with distinct own presence and identity journals')
}
