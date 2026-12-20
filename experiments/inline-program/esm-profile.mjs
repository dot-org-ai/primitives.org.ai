import assert from 'node:assert/strict'

export const esmFormat = 'portable-esm-live-binding/1'
const isInteger = (n) => Number.isInteger(n) && n >= 0 && n <= 9999

export function admitEsm(plan) {
  assert.equal(plan?.format, esmFormat)
  assert.deepEqual(Object.keys(plan).sort(), ['format', 'initial', 'steps'])
  assert(isInteger(plan.initial), 'invalid initializer')
  assert(Array.isArray(plan.steps) && plan.steps.length > 0 && plan.steps.length <= 16)
  for (const op of plan.steps) {
    assert(Array.isArray(op) && ((op[0] === 'read' && op.length === 1) ||
      (op[0] === 'write' && op.length === 2 && isInteger(op[1]))), 'invalid module instruction')
  }
  return plan
}

// Reference relation: each read observes the most recent write, or initializer.
export function esmReference(plan) {
  const { initial, steps } = admitEsm(plan)
  return steps.flatMap(([op], i) => {
    if (op !== 'read') return []
    const precedingWrites = steps.slice(0, i).filter(([tag]) => tag === 'write')
    return [['read', precedingWrites.at(-1)?.[1] ?? initial]]
  })
}
