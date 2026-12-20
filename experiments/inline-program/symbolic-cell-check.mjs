import assert from 'node:assert/strict'

// Terms are uninterpreted variables and free constructors; this checker does
// not enumerate any values, traces, or program lengths.
const v = (name) => ['var', name]
const append = (prefix, observation) => ['append', prefix, observation]
const source = { provider: v('source-cell'), trace: v('source-trace') }
const target = { cell: v('target-cell'), trace: v('target-trace') }
const arg = v('write-value')

function sourceStep(op) {
  switch (op) {
    // Imported alias resolves to this one provider cell. Setter uses arg.
    case 'observeImport': return [source.provider, append(source.trace, source.provider)]
    case 'callSetter': return [arg, source.trace]
    default: throw Error('Unknown source step')
  }
}

function lower(op) {
  switch (op) {
    case 'observeImport': return 'read'
    case 'callSetter': return 'write'
    default: throw Error('Unknown source step')
  }
}

function targetStep(op) {
  switch (op) {
    case 'read': return [target.cell, append(target.trace, target.cell)]
    case 'write': return [arg, target.trace]
    default: throw Error('Unknown target step')
  }
}

// Trusted reduction checker: orient only the two simulation premises.
// Normalize structural terms by substituting the corresponding source
// variable; no beta reduction, numeric operations, or user-supplied rules.
function reduce(term) {
  assert(Array.isArray(term))
  if (term[0] === 'var' && term.length === 2) {
    switch (term[1]) {
      case 'target-cell': return v('source-cell')
      case 'target-trace': return v('source-trace')
      case 'source-cell':
      case 'source-trace':
      case 'write-value': return term
      default: throw Error('Unknown symbolic variable')
    }
  }
  if (term[0] === 'append' && term.length === 3) return append(reduce(term[1]), reduce(term[2]))
  throw Error('Unknown symbolic constructor')
}

function verify(emitTarget) {
  for (const op of ['observeImport', 'callSetter']) {
    const [leftCell, leftTrace] = sourceStep(op)
    const [rightCell, rightTrace] = emitTarget(lower(op))
    assert.deepEqual(reduce(rightCell), reduce(leftCell))
    assert.deepEqual(reduce(rightTrace), reduce(leftTrace))
  }
}

verify(targetStep)
assert.throws(() => verify((op) => op === 'read' ? [target.cell, target.trace] : targetStep(op)))
assert.throws(() => verify((op) => op === 'write' ? [target.cell, target.trace] : targetStep(op)))
assert.throws(() => verify((op) => op === 'write' ? [arg, append(target.trace, arg)] : targetStep(op)))
console.log('Symbolic one-step equality discharged for read/write; 3 incorrect reductions rejected')

// The checker uses one fixed structural-induction inference rule:
// shared normalized initial states and preservation under every constructor
// of the source list alphabet imply equal final states for every finite list.
// The only state in the rule is [cell, ordered trace]; there are no hidden
// variables, branching, divergence, additional constructors or effects.
const statement = 'same-trace-and-final-cell-for-every-finite-source-step-list'
const constructors = ['observeImport', 'callSetter']
const cert = {
  theorem: statement,
  rule: 'list-induction',
  base: { cell: 'same-initial-cell', trace: 'empty' },
  hypothesis: ['equal-prior-cell', 'equal-ordered-trace-prefix'],
  cases: [['observeImport', 'read'], ['callSetter', 'write']],
}
function checkSequenceCertificate(certificate) {
  assert.equal(certificate.theorem, statement)
  assert.equal(certificate.rule, 'list-induction')
  // Normalize the empty source program and the empty target program by their
  // initialization definitions (arbitrary initial cell, empty trace).
  const sourceEmpty = [v('source-cell'), ['nil']]
  const targetEmpty = [v('target-cell'), ['nil']]
  assert.deepEqual(certificate.base, { cell: 'same-initial-cell', trace: 'empty' })
  assert.deepEqual([reduce(targetEmpty[0]), targetEmpty[1]], sourceEmpty)
  assert.deepEqual(certificate.hypothesis, ['equal-prior-cell', 'equal-ordered-trace-prefix'])
  assert(Array.isArray(certificate.cases) && certificate.cases.every(
    (item) => Array.isArray(item) && item.length === 2
  ))
  assert.deepEqual(certificate.cases.map(([op]) => op).sort(), constructors.toSorted())
  for (const [sourceOp, code] of certificate.cases) {
    assert.equal(code, lower(sourceOp), 'compiled opcode must agree with lowering')
    const [cell, trace] = sourceStep(sourceOp)
    const [otherCell, otherTrace] = targetStep(code)
    assert.deepEqual(reduce(otherCell), reduce(cell))
    assert.deepEqual(reduce(otherTrace), reduce(trace))
  }
}
checkSequenceCertificate(cert)
assert.throws(() => checkSequenceCertificate({ ...cert, base: { cell: 'unrelated', trace: 'empty' } }))
assert.throws(() => checkSequenceCertificate({ ...cert, hypothesis: ['equal-prior-cell'] }))
assert.throws(() => checkSequenceCertificate({ ...cert, cases: cert.cases.slice(0, 1) }))
assert.throws(() => checkSequenceCertificate({ ...cert, cases: [['observeImport', 'write'], ['callSetter', 'read']] }))
console.log('List-induction certificate accepted; 4 malformed or incomplete certificates rejected')
