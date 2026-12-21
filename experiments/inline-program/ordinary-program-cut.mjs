// Versioned transport-neutral conformance slice. The payload is an existing
// linked instruction artifact, not a second language or a compiler receipt.
export const ordinaryProgramCutFormat = 'portable-program/closed-linked-ordinary/1'
export const abruptProgramCutFormat = 'portable-program/closed-linked-ordinary-abrupt/1'
const linkedFormat = 'portable-linked-module-namespace-graph/2'
const entry = './entry.mjs', choose = entry + ':choose', latest = entry + ':latest'
const fields = ['entry', 'format', 'modules']
const moduleFields = ['aliases', 'cells', 'exports', 'namespaces', 'requests', 'steps', 'url']
const menu = Object.freeze([Object.freeze(['observe', 'number', 1])])
const result = Object.freeze(['latest', 'number'])
const limits = Object.freeze({ modules: 1, instructions: 3, expressionNodes: 20, expressionDepth: 6, calls: 2 })
const dependencies = Object.freeze([])
const maxBytes = 4096
const fail = reason => { throw Error('Invalid closed ordinary Program: ' + reason) }
const need = (ok, why = 'shape mismatch') => { if (!ok) fail(why) }
const keys = (v, names) => v !== null && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).sort().join() === names.slice().sort().join()
const vector = (v, length) => Array.isArray(v) && v.length === length
const equal = (a, b) => Array.isArray(b) ? vector(a, b.length) && b.every((v, i) => equal(a[i], v)) : Object.is(a, b)
const number = v => Number.isInteger(v) && v >= 0 && v <= 9999 && !Object.is(v, -0)
const lexicalName = v => typeof v === 'string' && /^[a-z][a-z0-9]{0,23}$/.test(v) &&
  !['choose', 'arguments', 'eval', 'observe', 'pause', 'undefined'].includes(v)

function admit(envelope, abrupt) {
  need(keys(envelope, fields) && envelope.format === linkedFormat && envelope.entry === entry && vector(envelope.modules, 1), 'entry or graph profile')
  const root = envelope.modules[0]
  need(keys(root, moduleFields) && root.url === entry && equal(root.requests, []) && equal(root.aliases, []) &&
    equal(root.namespaces, []) && equal(root.cells, [[choose, false], [latest, false]]) &&
    equal(root.exports, [['latest', latest]]) && vector(root.steps, 3), 'module or cell scope')
  const [fn, observe, publish] = root.steps
  need(vector(fn, 3) && fn[0] === 'eval-default-callable' && fn[1] === choose &&
    vector(fn[2], 2) && fn[2][0] === 'bounded-ordinary-expression', 'callable definition')
  need(equal(observe, ['observe', ['call-recursive', choose, 0]]) &&
    equal(publish, ['init', latest, ['call-recursive', choose, 3]]), 'caller effect/result menu')
  const tree = fn[2][1]
  let count = 0
  function type(node, local, depth, position = 'expression') {
    need(Array.isArray(node) && ++count <= limits.expressionNodes && depth <= limits.expressionDepth, 'expression budget')
    const [op, first, second, third] = node
    const child = n => type(n, local, depth + 1)
    if (op === 'let' && depth === 0 && vector(node, 4) && lexicalName(first)) {
      need(type(second, undefined, depth + 1) === 'number' &&
        type(third, first, depth + 1, abrupt ? 'finally' : 'expression') === 'number', 'lexical initialization')
      return 'number'
    }
    if (position === 'finally') {
      need(op === 'finally-return' && vector(node, 3), 'expected one replacing cleanup')
      need(type(first, local, depth + 1, 'throw') === 'completion' && child(second) === 'number', 'protected/cleanup typing')
      return 'number'
    }
    if (position === 'throw') {
      need(op === 'throw-number' && vector(node, 2) && child(first) === 'number', 'expected protected numeric throw')
      return 'completion'
    }
    if (depth === 0) fail('expected one lexical scope')
    if (op === 'number' && vector(node, 2) && number(first) ||
        op === 'argument' && vector(node, 1) ||
        op === 'local' && vector(node, 2) && local !== undefined && first === local) return 'number'
    if ((op === 'add' || op === 'less') && vector(node, 3)) {
      need(child(first) === 'number' && child(second) === 'number', 'numeric operand type')
      return op === 'add' ? 'number' : 'boolean'
    }
    if (op === 'choose' && vector(node, 4)) {
      need(child(first) === 'boolean' && child(second) === 'number' && child(third) === 'number', 'conditional operand type')
      return 'number'
    }
    fail('unadmitted expression operation')
  }
  need(type(tree, undefined, 0) === 'number', 'return type')
  return root.steps
}

export function readOrdinaryProgramCut(bytes) {
  need(ArrayBuffer.isView(bytes) && bytes instanceof Uint8Array && bytes.byteLength > 0 && bytes.byteLength <= maxBytes, 'byte budget')
  let text, value
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    value = JSON.parse(text)
    need(JSON.stringify(value) === text, 'expected compact JSON spelling')
  } catch {
    fail('expected bounded compact UTF-8 JSON')
  }
  need(keys(value, ['format', 'result', 'effects', 'dependencies', 'limits', 'program']) && [ordinaryProgramCutFormat, abruptProgramCutFormat].includes(value.format) &&
    equal(value.result, result) && equal(value.effects, menu) && equal(value.dependencies, dependencies) &&
    keys(value.limits, Object.keys(limits)) && Object.keys(limits).every(key => value.limits[key] === limits[key]), 'incompatible result, effects, dependencies or limits')
  admit(value.program, value.format === abruptProgramCutFormat)
  return value
}

export function encodeOrdinaryProgramCut(envelope, format = ordinaryProgramCutFormat) {
  // The same parsed bytes used by both readers carry only the portable
  // linked payload, declared menus, and bounds. No registration data.
  need([ordinaryProgramCutFormat, abruptProgramCutFormat].includes(format), 'unsupported profile')
  admit(envelope, format === abruptProgramCutFormat) // Preserve Number meaning before JSON can erase a sign or shape.
  const bytes = new TextEncoder().encode(JSON.stringify({ format, result, effects: menu,
    dependencies, limits, program: envelope }))
  readOrdinaryProgramCut(bytes)
  return bytes
}

export function inspectOrdinaryProgramCut(bytes) {
  const { program, format } = readOrdinaryProgramCut(bytes)
  const abrupt = format === abruptProgramCutFormat
  const [definition, observe, publish] = program.modules[0].steps
  const events = []
  const record = (kind, ...payload) => { if (abrupt) events.push([kind, ...payload]) }
  const call = supplied => {
    record('enter', choose, supplied)
    const evaluate = (node, frame) => {
      const [op, a, b, c] = node
      if (op === 'let') {
        const initialized = evaluate(b, frame)
        record('initialize-local', choose, a, initialized)
        return evaluate(c, { ...frame, local: initialized })
      }
      if (op === 'finally-return') {
        const [pendingKind, pendingPayload] = a
        need(pendingKind === 'throw-number', 'unexpected protected operation')
        const pending = { kind: 'throw', reason: 'number', value: evaluate(pendingPayload, frame) }
        record('throw-number', choose, pending.value)
        record('enter-finally', choose, pending)
        const cleanup = { kind: 'return', value: evaluate(b, frame) }
        record('return-finally', choose, cleanup.value)
        return cleanup.value
      }
      if (op === 'number') return a
      if (op === 'argument') return frame.actual
      if (op === 'local') return frame.local
      if (op === 'choose') {
        const selected = evaluate(a, frame)
        record('branch', choose, selected)
        return evaluate(selected ? b : c, frame)
      }
      const left = evaluate(a, frame), right = evaluate(b, frame)
      return op === 'add' ? left + right : left < right
    }
    const result = evaluate(definition[2][1], { actual: supplied })
    record('return', choose, result)
    return result
  }
  const observed = call(observe[1][2])
  record('caller-observe', entry, observed)
  const result = call(publish[2][2])
  record('caller-publish', latest, result)
  return { outcome: { result, effects: [['observe', observed]] }, internal: events }
}

export function interpretOrdinaryProgramCut(bytes) {
  return inspectOrdinaryProgramCut(bytes).outcome
}
