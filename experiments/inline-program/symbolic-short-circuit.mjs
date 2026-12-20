import assert from 'node:assert/strict'

// Truthiness/nullish classification is a premise, not an implementation of
// ToBoolean. No host JS objects/coercion, parser, or scheduler is in this model.
// Left/right values and ordered trace prefixes are free symbols.
const matrix = {
  '&&': { truthy: 'right', falsey: 'left', nullish: 'left' },
  '||': { truthy: 'left', falsey: 'right', nullish: 'right' },
  '??': { truthy: 'left', falsey: 'left', nullish: 'right' },
}
const L = ['symbol', 'left-value']
const R = ['symbol', 'right-payload']
const P = ['symbol', 'left-trace-prefix']
const Q = ['symbol', 'right-trace-prefix']
const returnsLeft = { completion: ['value', L], tape: [P] }
const returnsRight = (tag) => ({ completion: [tag, R], tape: [P, Q] })
function expected(op, left, rhsTag) {
  return matrix[op][left] === 'left' ? returnsLeft : returnsRight(rhsTag)
}
function stackBranch(op, left, dispatchRight) {
  const stack = [L]
  const truthy = left === 'truthy'
  const nullish = left === 'nullish'
  const take = op === '&&' ? truthy : op === '||' ? !truthy : nullish
  if (!take) return { completion: ['value', stack.at(-1)], tape: [P] }
  stack.pop()
  return dispatchRight()
}
function check(candidate) {
  let obligations = 0
  for (const op of Object.keys(matrix)) {
    for (const left of ['truthy', 'falsey', 'nullish']) {
      for (const rhsTag of ['value', 'throw', 'pause']) {
        let enters = 0
        const rhs = () => { enters++; return returnsRight(rhsTag) }
        assert.deepEqual(candidate(op, left, rhs), expected(op, left, rhsTag))
        assert.equal(enters, matrix[op][left] === 'right' ? 1 : 0)
        obligations++
      }
    }
  }
  assert.equal(obligations, 27)
}
check(stackBranch)
assert.throws(() => check((op, left, rhs) => stackBranch(op === '??' ? '||' : op, left, rhs)))
assert.throws(() => check((op, left, rhs) => { const eager = rhs(); return stackBranch(op, left, () => eager) }))
assert.throws(() => check((op, left, rhs) => {
  const output = stackBranch(op, left, rhs)
  return output.completion[0] === 'value' ? { ...output, completion: ['value', true] } : output
}))
console.log('27 symbolic branch obligations and three defective semantics rejected')
