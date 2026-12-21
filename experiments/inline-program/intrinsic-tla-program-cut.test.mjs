import { strict as assert } from 'node:assert'
import test from 'node:test'
import { createIntrinsicTlaProgramReference, encodeIntrinsicTlaProgramCut, readIntrinsicTlaProgramCut } from './intrinsic-tla-program-cut.mjs'

function fixture(fulfilled = true, seed = 17) {
  return { format: 'portable-linked-module-intrinsic-bind-scc/1', entry: './entry.mjs', modules: [
    { url: './await.mjs', requests: ['./core.mjs'], cells: [['./await.mjs:ready', true]], aliases: [['outcome', './core.mjs:outcome']],
      namespaces: [], exports: [['ready', './await.mjs:ready']], steps: [
        ['observe', ['number', 5]], ['promise-bind-await', 'init', './await.mjs:ready', fulfilled, seed], ['observe', ['cell', './await.mjs:ready']],
      ] },
    { url: './core.mjs', requests: ['./await.mjs'], cells: [['./core.mjs:outcome', false]], aliases: [['ready', './await.mjs:ready']],
      namespaces: [], exports: [['outcome', './core.mjs:outcome']], steps: [
        ['init', './core.mjs:outcome', ['cell', './await.mjs:ready']], ['observe', ['cell', './core.mjs:outcome']],
      ] },
    { url: './entry.mjs', requests: ['./core.mjs', './side.mjs'], cells: [], aliases: [['mark', './side.mjs:mark'], ['outcome', './core.mjs:outcome']],
      namespaces: [], exports: [['latest', './core.mjs:outcome']], steps: [['observe', ['cell', './core.mjs:outcome']]] },
    { url: './side.mjs', requests: [], cells: [['./side.mjs:mark', false]], aliases: [], namespaces: [], exports: [['mark', './side.mjs:mark']],
      steps: [['init', './side.mjs:mark', ['number', 6]], ['observe', ['cell', './side.mjs:mark']]] },
  ] }
}

test('intrinsic resume initializes the awaited cell before dependency release; rejection does not', () => {
  for (const fulfilled of [true, false]) {
    const program = fixture(fulfilled)
    const bytes = encodeIntrinsicTlaProgramCut(program)
    assert.deepEqual(readIntrinsicTlaProgramCut(bytes).program, program)
    const machine = createIntrinsicTlaProgramReference(bytes), first = machine.step()
    assert.deepEqual(first.after.binding, ['uninitialized'])
    assert.deepEqual(first.after.queue, [['resume', './await.mjs', 1, fulfilled, 17]])
    const resume = machine.step()
    assert.deepEqual(resume.after.binding, fulfilled ? ['number', 17] : ['uninitialized'])
    assert.deepEqual(resume.after.dependent, ['uninitialized'])
    assert.equal(resume.after.publishable, false)
    assert.throws(() => machine.result(), /pending intrinsic reaction/)
    const settle = machine.step()
    assert.equal(settle.after.publishable, fulfilled)
    assert.deepEqual(machine.result(), fulfilled ? { status:'ok', result:17, effects: [
      ['observe', './await.mjs', 5], ['observe', './side.mjs', 6], ['observe', './await.mjs', 17],
      ['observe', './core.mjs', 17], ['observe', './entry.mjs', 17],
    ] } : { status:'PromiseRejection', rejection:17, effects: [['observe', './await.mjs', 5], ['observe', './side.mjs', 6]] })
  }
  for (const edit of [
    p => { p.modules[0].steps[1][4] = -0 },
    p => { p.modules[0].steps[1][3] = 'truthy' },
    p => { p.modules[0].steps[1][2] = './side.mjs:mark' },
    p => { p.modules[2].requests.reverse() },
  ]) {
    const bad = fixture()
    edit(bad)
    assert.throws(() => encodeIntrinsicTlaProgramCut(bad), /Invalid intrinsic TLA Program/)
  }
})
