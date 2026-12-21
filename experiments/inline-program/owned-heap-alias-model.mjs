import assert from 'node:assert/strict'

// Alias identity is a private heap key; no scalar observations export it.
export function ownedHeapAliasModel(tape, fault) {
  const heap=new Map(), env=new Map(), trace=[], journal=[]
  let next=0
  const allocate=(slots=new Map())=>{const id=next++; heap.set(id,slots);return id}
  const ref=name=>{assert(env.has(name));return env.get(name)}
  for(const [op,name,key,value] of tape) {
    if(op==='allocate') env.set(name,fault==='collapse-disjoint'&&next>0?0:allocate())
    else if(op==='alias') {
      const id=ref(key)
      env.set(name,fault==='copy-alias'?allocate(new Map(heap.get(id))):id)
    } else if(op==='write') {
      const id=ref(name)
      heap.get(id).set(key,value)
      journal.push([id,key,value])
    } else if(op==='observe') trace.push(heap.get(ref(name)).get(key))
    else assert.fail('unrecognized input')
  }
  return {trace,journal,objects:heap.size}
}

// One independent implementation strategy for native observation: JavaScript object
// identity & own-property store. The oracle retains only selected scalar reads.
function native(tape) {
  const env=new Map(), trace=[]
  for(const [op,name,key,value] of tape) {
    if(op==='allocate') env.set(name,Object.create(null))
    else if(op==='alias') env.set(name,env.get(key))
    else if(op==='write') env.get(name)[key]=value
    else if(op==='observe') trace.push(env.get(name)[key])
  }
  return trace
}
export function modelControls() {
  const start=[['allocate','main'],['write','main','x',7],['alias','a','main'],['allocate','spare'],['write','spare','x',7]]
  const masked=[...start,['write','a','x',9],['write','main','x',9],['write','spare','x',9],
    ['observe','main','x'],['observe','a','x'],['observe','spare','x']]
  const visible=[...start,['write','a','x',9],['observe','main','x'],['observe','spare','x']]
  for(const tape of [masked,visible]) assert.deepEqual(ownedHeapAliasModel(tape).trace,native(tape))
  for(const mutation of ['copy-alias','collapse-disjoint']) {
    const full=ownedHeapAliasModel(masked)
    const mutant=ownedHeapAliasModel(masked,mutation)
    assert.deepEqual(mutant.trace, full.trace)
    assert.notDeepEqual([mutant.journal,mutant.objects],[full.journal,full.objects])
    assert.notDeepEqual(ownedHeapAliasModel(visible,mutation).trace,native(visible))
  }
}
if(process.argv[1]?.endsWith('/owned-heap-alias-model.mjs')) {
  modelControls()
  console.log('2 independent native observation controls; 2 identity mutants rejected even with matching scalars')
}
