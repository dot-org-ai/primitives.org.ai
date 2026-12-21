import assert from 'node:assert/strict'

// Independent fixture model. The producer takes exactly one initialization
// step. The consumer needs at most two operand visits. This does not model
// Cap'n Web framing, actual module jobs, authentication or OS recovery.
const tag = Object.freeze({kind:'undefined'})
export const scalarCases = Object.freeze({
  null: {type:'null',value:null},
  undefined: {type:'undefined',value:tag},
  false: {type:'boolean',value:false},
  zero: {type:'number',value:0},
  string: {type:'string',value:'é😀'},
})
const serialize = v => JSON.parse(JSON.stringify(v))
const nullish = t => t === 'null' || t === 'undefined'

export function modelPublication(present, initialized, left, right, mutation) {
  const visits=[]
  if (!present) {
    if (mutation !== 'absent-is-undefined') return {status:'missing', visits}
    initialized=true; left=scalarCases.undefined
  }
  if (!initialized) return {status:'uninitialized',visits}
  const admit = record => {
    if (!record || !Object.hasOwn(record,'value')) return false
    const expected=Object.values(scalarCases).find(candidate=>candidate.type===record.type)
    if (mutation === 'zero-is-boxed-undefined' && record.type==='number' && record.value?.kind==='undefined') return true
    return expected && JSON.stringify(expected)===JSON.stringify(record)
  }
  if (!admit(left)) return {status:'malformed',visits}
  const journal=[serialize(left)]
  visits.push('left')
  let value=left.value
  if (nullish(left.type)) {
    if (!admit(right)) return {status:'malformed',visits,journal}
    visits.push('right')
    journal.push(serialize(right))
    value=nullish(right.type)?7:right.value
  }
  return {status:'returned', visits, journal, terminal:{result:{kind:'return',value}, observations:[value]}}
}

export function checkModel() {
  const cases=Object.values(scalarCases)
  const raw=r=>r.type==='undefined'?undefined:r.value
  for(const left of cases)for(const right of cases) {
    const visits=[]
    const read=(label,value)=>{visits.push(label);return raw(value)}
    const result=read('left',left) ?? (read('right',right) ?? 7)
    const m=modelPublication(true,true,left,right)
    assert.equal(m.status,'returned')
    assert.deepEqual(m.visits,visits)
    assert.deepEqual(m.terminal,{result:{kind:'return',value:result}, observations:[result]})
    assert.deepEqual(m.journal,visits.length===1?[left]:[left,right])
    assert.equal(modelPublication(false,true,left,right).status,'missing')
    assert.equal(modelPublication(true,false,left,right).status,'uninitialized')
  }
  const undef=scalarCases.undefined
  assert.equal(modelPublication(true,true,{type:'undefined'},undef).status,'malformed')
  assert.equal(modelPublication(true,true,{type:'undefined',value:null},undef).status,'malformed')
  const boxed={type:'number',value:tag}
  assert.equal(modelPublication(true,true,boxed,undef).status,'malformed')
  assert.notEqual(modelPublication(true,true,boxed,undef,'zero-is-boxed-undefined').status,'malformed')
  assert.notEqual(modelPublication(false,true,undef,undef,'absent-is-undefined').status,'missing')
  return {nativePairs:25, unavailableControls:50, malformedControls:3, killedMutants:2}
}

if (import.meta.main || process.argv[1]?.endsWith('/check-typed-port-publication.mjs')) console.log(checkModel())
