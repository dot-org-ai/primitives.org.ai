import assert from 'node:assert/strict'

// Deliberately closed fixture profile, not a general GraphDL schema or Program validator.
const operations = {
  request: 'request@1',
  'opportunities.current': 'opportunities.current@1',
  'ai.reconnectRequest': 'ai.reconnectRequest@1',
}
const expected = [
  ['bind', 'item', ['call', 'request']],
  ['when', ['===', ['field', 'item', 'id'], ['text', 'O7']],
    ['call', 'opportunities.current', ['field', 'item', 'id']]],
  ['return', ['call', 'ai.reconnectRequest', ['field', 'item', 'note']]],
]
export const format = 'inline-branch-fixture/1'

export function readSource(document) {
  const f = document?.Function
  if (f?.name !== 'choose' || f.implementation?.language !== 'typescript' ||
      typeof f.implementation.source !== 'string' || f.implementation.source.length > 4096) {
    throw new Error('Unsupported fixture declaration')
  }
  return f.implementation.source
}

export function admit(program) {
  assert.equal(program.format, format, 'unsupported Program format')
  assert.deepEqual(Object.keys(program).sort(), ['code', 'dependencies', 'format'])
  assert.deepEqual(program.dependencies, operations, 'unsupported operation pins')
  assert.deepEqual(program.code, expected, 'unsupported fixture instruction')
  return program
}

// Reference semantics: independent of the compiler, RPC transport and runtime.
export async function reference(program, call) {
  const { code } = admit(program)
  const item = await call(code[0][2][1], [])
  const condition = code[1][1]
  const selected = item[condition[1][2]] === condition[2][1] ? code[1][2] : code[2][1]
  return call(selected[1], [item[selected[2][2]]])
}
