import assert from 'node:assert/strict'

// Tiny abstract contract. These atoms represent free, otherwise
// uninterpreted payloads and trace prefixes; owner/step equality classes
// are explicit. No grammar, publication, authority or runtime is modeled.
const owner = 'invocation-a'
const step = 'pause-1'
const tape = [['symbol', 'trace-prefix']]
const input = ['symbol', 'resume-value']
const observation = ['symbol', 'observation']
const state = (pending) => ({ owner, pc: step, pending, tape, operand: null })
const suspended = state({ owner, step }), runnable = state(null)
const request = (tag, invocation = owner, site = step) => ({
  tag, owner: invocation, step: site, value: tag === 'observe' ? observation : input,
})

function transition(s, action) {
  if (s.owner !== action.owner || s.pc !== action.step) return [s, 'denied']
  if (s.pending !== null) {
    if (action.tag !== 'reply' || action.owner !== s.pending.owner || action.step !== s.pending.step) return [s, 'denied']
    return [{ ...s, pc: 'next', pending: null, operand: action.value }, 'advanced']
  }
  if (action.tag === 'observe') {
    return [{ ...s, tape: [...s.tape, ['observation', action.value]], pc: 'next' }, 'advanced']
  }
  if (action.tag === 'suspend') return [{ ...s, pending: { owner: s.owner, step: s.pc } }, 'waiting']
  return [s, 'denied']
}

function check(stepFn) {
  for (const s of [runnable, suspended]) {
    for (const kind of ['observe', 'suspend', 'reply']) {
      for (const invocation of [owner, 'invocation-other']) {
        for (const site of [step, 'pause-other']) {
          const action = request(kind, invocation, site)
          let expected = [s, 'denied']
          if (invocation === owner && site === step) {
            if (s === runnable && kind === 'observe') expected = [
              { owner, pc: 'next', pending: null, operand: null, tape: [...tape, ['observation', observation]] }, 'advanced',
            ]
            if (s === runnable && kind === 'suspend') expected = [suspended, 'waiting']
            if (s === suspended && kind === 'reply') expected = [
              { owner, pc: 'next', pending: null, operand: input, tape }, 'advanced',
            ]
          }
          assert.deepEqual(stepFn(s, action), expected)
        }
      }
    }
  }
  const reply = request('reply')
  const [next, status] = stepFn(suspended, reply)
  assert.equal(status, 'advanced')
  assert.deepEqual(stepFn(next, reply), [next, 'denied'])
}

check(transition)
assert.throws(() => check((s, a) => transition(s, { ...a, owner })))
assert.throws(() => check((s, a) => transition(s, { ...a, step })))
assert.throws(() => check((s, a) => {
  const [next, status] = transition(s, a)
  return a.tag === 'reply' && status === 'advanced'
    ? [{ ...next, tape: [...next.tape, ['observation', input]] }, status] : [next, status]
}))
console.log('24 symbolic transition cases, one stale-reply check, three defective transition rules rejected')
