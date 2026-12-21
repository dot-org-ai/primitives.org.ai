import { strict as assert } from 'node:assert'
import test from 'node:test'
import { abruptProgramCutFormat, inspectOrdinaryProgramCut, encodeOrdinaryProgramCut, interpretOrdinaryProgramCut, readOrdinaryProgramCut } from './ordinary-program-cut.mjs'

const module = './entry.mjs', choose = module + ':choose', latest = module + ':latest'
function fixture() {
  return { format: 'portable-linked-module-namespace-graph/2', entry: module, modules: [{
    url: module, requests: [], cells: [[choose, false], [latest, false]], aliases: [], namespaces: [],
    exports: [['latest', latest]], steps: [
      ['eval-default-callable', choose, ['bounded-ordinary-expression',
        ['let', 'prior', ['add', ['argument'], ['number', 2]],
          ['choose', ['less', ['argument'], ['number', 3]], ['add', ['local', 'prior'], ['number', 5]],
            ['add', ['local', 'prior'], ['number', 7]]]]]],
      ['observe', ['call-recursive', choose, 0]],
      ['init', latest, ['call-recursive', choose, 3]],
    ],
  }] }
}

test('independent conformance reader interprets only the existing bounded expression and exact caller profile', () => {
  const original = fixture(), bytes = encodeOrdinaryProgramCut(original)
  assert.deepEqual(readOrdinaryProgramCut(bytes).program, original)
  assert.deepEqual(interpretOrdinaryProgramCut(bytes), { result: 12, effects: [['observe', 7]] })
  const replay = new Uint8Array(bytes)
  assert.deepEqual(interpretOrdinaryProgramCut(replay), { result: 12, effects: [['observe', 7]] })
  for (const mutate of [
    p => { p.effects[0][2] = 2 },
    p => { p.dependencies.push('host.read@1') },
    p => { p.limits.calls++ },
    p => { p.result[1] = 'string' },
    p => { p.certificate = { type: 'proof' } },
    p => { p.program.modules[0].steps[0][2][1][3][3] = ['call', 'ambient'] },
    p => { p.program.modules[0].steps[0][2][1][2] = ['local', 'prior'] },
  ]) {
    const artifact = readOrdinaryProgramCut(bytes)
    mutate(artifact)
    assert.throws(() => interpretOrdinaryProgramCut(new TextEncoder().encode(JSON.stringify(artifact))), /Invalid closed ordinary Program/)
  }
  const bad = fixture()
  bad.modules[0].steps[0][2][1][2][2] = ['number', -0]
  assert.throws(() => encodeOrdinaryProgramCut(bad), /Invalid closed ordinary Program/)
  const duplicate = new TextDecoder().decode(bytes).replace('{"format":','{"format":"forged","format":')
  assert.throws(() => readOrdinaryProgramCut(new TextEncoder().encode(duplicate)), /Invalid closed ordinary Program/)
  assert.throws(() => readOrdinaryProgramCut(new Uint8Array(4097)), /byte budget/)
})

test('abrupt profile preserves the protected completion as diagnostic data, not an effect', () => {
  const ordinary = fixture(), abrupt = structuredClone(ordinary)
  const root = abrupt.modules[0].steps[0][2][1]
  root[3] = ['finally-return', ['throw-number', ['add', ['local', 'prior'], ['number', 10]]], root[3]]
  const encoded = encodeOrdinaryProgramCut(abrupt, abruptProgramCutFormat)
  const a = inspectOrdinaryProgramCut(encoded)
  root[3][1][1][2] = ['number', 20]
  const alternate = encodeOrdinaryProgramCut(abrupt, abruptProgramCutFormat)
  const b = inspectOrdinaryProgramCut(alternate)
  assert.deepEqual(a.outcome, interpretOrdinaryProgramCut(encodeOrdinaryProgramCut(ordinary)))
  assert.deepEqual(a.outcome, b.outcome)
  assert.deepEqual(a.internal.filter(([kind]) => kind === 'throw-number').map(event => event[2]), [12, 15])
  assert.deepEqual(b.internal.filter(([kind]) => kind === 'throw-number').map(event => event[2]), [22, 25])
  assert.deepEqual(a.internal.filter(([kind]) => kind === 'caller-publish'), [['caller-publish', latest, 12]])
  assert.throws(() => encodeOrdinaryProgramCut(ordinary, abruptProgramCutFormat), /replacing cleanup/)
  assert.throws(() => encodeOrdinaryProgramCut(abrupt), /unadmitted expression/)
})
