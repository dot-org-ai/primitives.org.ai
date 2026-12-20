import assert from 'node:assert/strict'
// Finite tags with opaque payload/effect symbols; no runtime or source theorem.
const missing = Symbol('missing'), undef = Symbol('undefined'), nul = Symbol('null')
const effect = Symbol('argument effect'), parameter = Symbol('default'), reject = Symbol('argument rejection')
function model(first, rejected, choose = (v) => v === missing || v === undef) {
  const trace = [effect]
  if (rejected) return { trace, completion: reject }
  return { trace, parameter: choose(first) ? parameter : first }
}
function check(candidate) {
  for (const value of [missing, undef, nul]) {
    assert.deepEqual(candidate(value, true), { trace: [effect], completion: reject })
    assert.deepEqual(candidate(value, false), { trace: [effect], parameter: value === nul ? nul : parameter })
  }
}
check(model)
assert.throws(() => check((v, r) => model(v, r, () => true)))
assert.throws(() => check((v, r) => r ? { trace: [], completion: reject } : model(v, r)))
assert.throws(() => check((v, r) => r ? { ...model(v, r), parameter } : model(v, r)))
console.log('6 symbolic default obligations; 3 mutants rejected')
