import assert from 'node:assert/strict'

// Closed completion algebra: normal, primitive return/throw, and a distinct
// out-of-language abort. Value and trace-prefix symbols are uninterpreted.
// This is not general ECMAScript UpdateEmpty, a scheduler, or runtime code.
const tags = ['normal', 'return', 'throw', 'abort']
const completion = (tag, from) => tag === 'normal' ? ['normal'] : [tag, ['value', from]]
const bodyTrace = [['trace-segment', 'body']]
const cleanupTrace = [['trace-segment', 'cleanup']]

function source(body, cleanup) {
  if (body[0] === 'abort') return { done: body, trace: bodyTrace }
  return {
    done: cleanup[0] === 'normal' ? body : cleanup,
    trace: bodyTrace.concat(cleanupTrace),
  }
}

// A separate implementation-shaped model chooses transitions on explicit
// frames; saving the pending body completion itself preserves its value.
function target(body, cleanup) {
  const trace = []
  const machine = { pc: 'body', pending: null }
  let terminal
  while (machine.pc !== 'done') {
    if (machine.pc === 'body') {
      trace.push(...bodyTrace)
      machine.pending = body
      if (body[0] === 'abort') {
        terminal = body
        machine.pc = 'done'
      } else machine.pc = 'finally'
    } else if (machine.pc === 'finally') {
      trace.push(...cleanupTrace)
      switch (cleanup[0]) {
        case 'return':
        case 'throw':
        case 'abort': machine.pending = cleanup; break
        case 'normal': break
        default: throw Error('Invalid modeled cleanup outcome')
      }
      machine.pc = 'unwind'
    } else if (machine.pc === 'unwind') {
      terminal = machine.pending
      machine.pc = 'done'
    } else throw Error('Invalid frame')
  }
  return { done: terminal, trace }
}

function check(candidate) {
  let obligations = 0
  for (const bodyTag of tags) for (const cleanupTag of tags) {
    const body = completion(bodyTag, 'body')
    const cleanup = completion(cleanupTag, 'cleanup')
    assert.deepEqual(candidate(body, cleanup), source(body, cleanup))
    obligations++
  }
  assert.equal(obligations, 16)
}

check(target)
assert.throws(() => check((body, cleanup) => ({
  ...target(body, cleanup),
  done: body[0] !== 'abort' && cleanup[0] === 'normal' ? cleanup : target(body, cleanup).done,
})))
assert.throws(() => check((body, cleanup) => ({
  ...target(body, cleanup),
  trace: body[0] === 'abort' ? bodyTrace.concat(cleanupTrace) : target(body, cleanup).trace,
})))
assert.throws(() => check((body, cleanup) => ({
  ...target(body, cleanup),
  done: body[0] === 'throw' && cleanup[0] === 'return' ? body : target(body, cleanup).done,
})))
console.log('16 cleanup tag-pair obligations with symbolic payloads and traces; three incorrect frame rules rejected')
