import assert from 'node:assert/strict'

// Independent, finite semantic reference: [[Call]]-like behavior has a separate
// immutable descriptor and allocation identity; only own scalar slots can change.
export function callableRecordModel(tape, fault) {
  const descriptors=[], slots=[], names=new Map(), trace=[], journal=[]
  for(const [op,name,...rest] of tape) {
    if(op==='make') {
      names.set(name,slots.length)
      slots.push(new Map())
      descriptors.push(Object.freeze({ offset:rest[0], bodyMarker:rest[1] }))
      continue
    }
    if(op==='alias') { names.set(name,names.get(rest[0])); continue }
    const id=names.get(name), props=slots[id]
    assert(props)
    const [k,v]=rest
    if(op==='write') {
      props.set(k,v)
      journal.push(['write',id,k,v])
    } else if(op==='read') {
      trace.push(props.get(k))
      journal.push(['read',id,k])
    } else if(op==='call') {
      const desc=descriptors[fault==='coalesce-call-targets'?0:id]
      const result=k+(fault==='call-slot-dispatch'&&props.has('offset')?props.get('offset'):desc.offset)
      if(desc.bodyMarker!==null) trace.push(desc.bodyMarker); trace.push(result)
      journal.push(['call',id,k,desc.bodyMarker,result])
    } else assert.fail('invalid operation')
  }
  return {trace,journal,allocations:slots.length}
}

function native(tape) {
  const names=new Map(),trace=[]
  for(const [op,name,key,val] of tape) {
    if(op==='make') names.set(name, function(arg){ if(val!==null) trace.push(val); return arg+key })
    else if(op==='alias') names.set(name,names.get(key))
    else if(op==='write') names.get(name)[key]=val
    else if(op==='read') trace.push(names.get(name)[key])
    else if(op==='call') trace.push(names.get(name)(key))
  }
  return trace
}
export function callableControls() {
  const tape=[['make','first',2,71],['make','second',2,82],['alias','a','first'],
    ['call','a',5],['write','a','offset',50],['call','first',5],['call','second',5],['read','first','offset']]
  const result=callableRecordModel(tape)
  assert.deepEqual(result.trace,native(tape))
  assert.deepEqual(result.trace,[71,7,71,7,82,7,50])
  assert.notDeepEqual(callableRecordModel(tape,'call-slot-dispatch').trace,result.trace)
  assert.notDeepEqual(callableRecordModel(tape,'coalesce-call-targets').trace,result.trace)
  const masked=tape.map(op=>op[0]==='make'&&op[1]==='second'?[...op.slice(0,3),71]:op)
  const retarget=masked.map(op=>op[0]==='call'&&op[1]==='second'?['call','first',5]:op)
  assert.deepEqual(native(masked),native(retarget))
  assert.notDeepEqual(callableRecordModel(masked).journal,callableRecordModel(retarget).journal)
}
if(process.argv[1]?.endsWith('/owned-callable-record-model.mjs')) {
  callableControls()
  console.log('3 native model controls and 2 killed mutants; equal returns do not establish call identity')
}
