import assert from 'node:assert/strict'

// Deliberately independent typed source fragment. No linked code, target
// reducer, parser, or authority is involved here.
const integer = x => Number.isSafeInteger(x) && Math.abs(x) <= 100
const keys = (v, ...required) => v !== null && typeof v === 'object' &&
  Object.keys(v).length === required.length && required.every(k => Object.hasOwn(v, k))
const validOutcome = v => keys(v, 'kind', 'value') &&
  ['fulfill', 'throw'].includes(v.kind) && integer(v.value)
const abrupt = (value, origin) => ({kind:'throw', value, origin})

export function catchAwaitFinallyCertificate(plan) {
  if (!keys(plan,'body','handler','cleanup') || !validOutcome(plan.body) ||
      !validOutcome(plan.cleanup) || !keys(plan.handler,'mode','operand') ||
      !['recover','rethrow'].includes(plan.handler.mode) ||
      !['caught','shadow'].includes(plan.handler.operand)) throw new TypeError('source fragment')
  const observations = [], states = []
  let selected = {kind:'normal', value:plan.body.value, origin:'body'}
  if (plan.body.kind === 'throw') {
    const catchEnv = {id:'catch:e', value:plan.body.value}
    const operandEnv = plan.handler.operand === 'caught' ? catchEnv : {id:'nested:e', value:7}
    states.push({region:'catch', binding:catchEnv, operand:operandEnv})
    observations.push(['catch',catchEnv.value], ['operand',operandEnv.value])
    selected = plan.handler.mode === 'rethrow' ? abrupt(operandEnv.value,'catch')
      : {kind:'normal', value:operandEnv.value, origin:'catch'}
  }
  states.push({region:'finally', pending:selected, lexical:{id:'outer:e',value:99}})
  observations.push(['enter-cleanup',99])
  const final = plan.cleanup.kind === 'throw' ? abrupt(plan.cleanup.value,'finally') : selected
  if(plan.cleanup.kind === 'fulfill') observations.push(['exit-cleanup',plan.cleanup.value])
  if(final.kind === 'normal') observations.push(['publication',final.value])
  return {states, observations, final}
}

export function verifyCatchAwaitFinallyCertificate(plan, candidate) {
  assert.deepStrictEqual(candidate, catchAwaitFinallyCertificate(plan))
}

const gate = () => {
  let resolve, reject
  const promise = new Promise((a,b)=>{resolve=a;reject=b})
  return {promise,resolve,reject}
}

// Fixed authored native control; no source-string execution.
async function native(plan) {
  const entered = gate(), release = gate()
  const events = []
  let done = false
  async function authored() {
    const e = 99
    let value
    try {
      if(plan.body.kind === 'throw') throw plan.body.value
      value = plan.body.value
    } catch(e) {
      events.push(['catch',e])
      if(plan.handler.operand === 'shadow') {
        const e = 7
        events.push(['operand',e])
        if(plan.handler.mode === 'rethrow') throw e
        value = e
      } else {
        events.push(['operand',e])
        if(plan.handler.mode === 'rethrow') throw e
        value = e
      }
    } finally {
      events.push(['enter-cleanup',e])
      entered.resolve()
      events.push(['exit-cleanup',await release.promise])
    }
    events.push(['publication',value])
    return value
  }
  const result = authored().then(
    value=>{done=true;return {kind:'normal',value}},
    value=>{done=true;return {kind:'throw',value}},
  )
  await entered.promise
  await Promise.resolve()
  assert.equal(done,false)
  assert.equal(events.at(-1)[0],'enter-cleanup')
  release[plan.cleanup.kind === 'throw' ? 'reject' : 'resolve'](plan.cleanup.value)
  return {observations:events, final:await result}
}

if(process.argv[1]?.endsWith('/check-catch-await-finally-source.mjs')){
  let count=0, refusals=0
  for(const kind of ['fulfill','throw']) for(const mode of ['recover','rethrow'])
  for(const operand of ['caught','shadow']) for(const cleanup of ['fulfill','throw'])
  for(const value of [0,7,42]){
    const plan={body:{kind,value},handler:{mode,operand},cleanup:{kind:cleanup,value}}
    const candidate=catchAwaitFinallyCertificate(plan)
    verifyCatchAwaitFinallyCertificate(plan,candidate)
    const {origin,...expected}=candidate.final
    assert.deepEqual(await native(plan),{observations:candidate.observations,final:expected})
    const bad=structuredClone(candidate)
    bad.states.at(-1).region='catch'
    assert.throws(()=>verifyCatchAwaitFinallyCertificate(plan,bad));refusals++
    if(kind==='throw'){
      const retarget=structuredClone(candidate)
      retarget.states[0].operand.id=operand==='caught'?'nested:e':'catch:e'
      assert.throws(()=>verifyCatchAwaitFinallyCertificate(plan,retarget));refusals++
    }
    count++
  }
  for(const value of [null,'throw',{kind:'throw',value:42}])
    assert.throws(()=>catchAwaitFinallyCertificate({body:{kind:'throw',value},handler:{mode:'recover',operand:'caught'},cleanup:{kind:'fulfill',value:0}}),TypeError)
  console.log(count+' native lexical catch/await-finally comparisons; '+refusals+' region/binding counterfactuals refused')
}
