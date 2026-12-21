// Closed pair + independent side module. The existing linked payload is not
// translated to another IR or allowed to select a caller/receipt.
export const intrinsicTlaProgramCutFormat = 'portable-program/closed-linked-intrinsic-tla/1'
export const intrinsicTlaLinkedFormat = 'portable-linked-module-intrinsic-bind-scc/1'
const entry = './entry.mjs', core = './core.mjs', owner = './await.mjs', side = './side.mjs'
const ready = owner + ':ready', outcome = core + ':outcome', mark = side + ':mark'
const limits = { modules: 4, instructions: 8, intrinsicAwaits: 1, jobs: 3 }
const effects = [['observe', 'number', 5]]
const result = ['latest', 'number']
const rejection = ['intrinsic-rejection', 'number']
const dependencies = []
const fail = detail => { throw Error('Invalid intrinsic TLA Program: ' + detail) }
const need = (ok, detail) => { if (!ok) fail(detail) }
const number = value => Number.isInteger(value) && value >= 0 && value <= 9999 && !Object.is(value, -0)
function exact(actual, expected) {
  if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length &&
    expected.every((item, i) => exact(actual[i], item))
  if (expected && typeof expected === 'object') return actual && typeof actual === 'object' && !Array.isArray(actual) &&
    Object.keys(actual).length === Object.keys(expected).length &&
    Object.keys(expected).every(key => Object.hasOwn(actual, key) && exact(actual[key], expected[key]))
  return Object.is(actual, expected)
}
const module = (url, requests, cells, aliases, exports, steps) => ({ url, requests, cells, aliases, namespaces: [], exports, steps })

function admit(program) {
  const awaiter = program?.modules?.[0], sibling = program?.modules?.[3]
  const literal = awaiter?.steps?.[0]?.[1]?.[1], sideLiteral = sibling?.steps?.[0]?.[2]?.[1]
  const fulfilled = awaiter?.steps?.[1]?.[3], scalar = awaiter?.steps?.[1]?.[4]
  need(number(literal) && number(sideLiteral) && typeof fulfilled === 'boolean' && number(scalar), 'only bounded scalar literals and owned intrinsic outcome')
  need(exact(program, { format: intrinsicTlaLinkedFormat, entry, modules: [
    module(owner, [core], [[ready, true]], [['outcome', outcome]], [['ready', ready]], [
      ['observe', ['number', literal]], ['promise-bind-await', 'init', ready, fulfilled, scalar], ['observe', ['cell', ready]],
    ]),
    module(core, [owner], [[outcome, false]], [['ready', ready]], [['outcome', outcome]], [
      ['init', outcome, ['cell', ready]], ['observe', ['cell', outcome]],
    ]),
    module(entry, [core, side], [], [['mark', mark], ['outcome', outcome]], [['latest', outcome]], [
      ['observe', ['cell', outcome]],
    ]),
    module(side, [], [[mark, false]], [], [['mark', mark]], [
      ['init', mark, ['number', sideLiteral]], ['observe', ['cell', mark]],
    ]),
  ] }), 'closed topology, cell binding, or instruction order mismatch')
}

export function readIntrinsicTlaProgramCut(bytes) {
  need(ArrayBuffer.isView(bytes) && bytes instanceof Uint8Array && bytes.byteLength > 0 && bytes.byteLength <= 4096, 'byte bound')
  let text, packet
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    packet = JSON.parse(text)
    need(JSON.stringify(packet) === text, 'non-compact JSON')
  } catch { fail('expected compact UTF-8 JSON') }
  need(exact(packet, { format: intrinsicTlaProgramCutFormat, result, rejection, effects, dependencies, limits, program: packet?.program }),
    'unsupported result, effect menu, dependency or budget')
  admit(packet.program)
  return packet
}

export function encodeIntrinsicTlaProgramCut(program) {
  admit(program)
  const bytes = new TextEncoder().encode(JSON.stringify({ format: intrinsicTlaProgramCutFormat, result, rejection, effects, dependencies, limits, program }))
  readIntrinsicTlaProgramCut(bytes)
  return bytes
}

// A separate finite reference over this actual linked shape. A local queue
// owns two reaction steps; exposing a snapshot never accepts a delivery.
export function createIntrinsicTlaProgramReference(bytes) {
  const { program } = readIntrinsicTlaProgramCut(bytes)
  const [awaiter, hub, top, independent] = program.modules
  const cells = new Map(), effects = [], jobs = [['start', top.url]]
  let completion
  const snapshot = () => ({
    queue: jobs.map(job => [...job]),
    binding: cells.has(ready) ? ['number', cells.get(ready)] : ['uninitialized'],
    dependent: cells.has(outcome) ? ['number', cells.get(outcome)] : ['uninitialized'],
    publishable: completion?.status === 'ok',
  })
  function step() {
    const job = jobs.shift()
    if (!job) return null
    const events = []
    const read = ([op, value], url) => {
      if (op === 'number') return value
      need(cells.has(value), 'reference unavailable')
      const resolved = cells.get(value)
      events.push(['reference', url, value, resolved])
      return resolved
    }
    const init = (url, cell, value) => {
      need(!cells.has(cell), 'duplicate initialization')
      cells.set(cell, value)
      events.push(['init', url, cell, value])
    }
    const drive = ({ url }, op) => {
      if (op[0] === 'init') init(url, op[1], read(op[2], url))
      else {
        const effect = ['observe', url, read(op[1], url)]
        events.push(effect)
        effects.push(effect)
      }
    }
    const enqueue = next => { jobs.push(next); events.push(['enqueue', ...next]) }
    if (job[0] === 'start') {
      drive(awaiter, awaiter.steps[0])
      const [, , cell, fulfilled, seed] = awaiter.steps[1]
      events.push(['open', awaiter.url, 1, cell])
      enqueue(['resume', awaiter.url, 1, fulfilled, seed])
      independent.steps.forEach(op => drive(independent, op))
    } else if (job[0] === 'resume') {
      const [, url, , fulfilled, seed] = job
      events.push(job)
      if (fulfilled) {
        init(url, awaiter.steps[1][2], seed)
        drive(awaiter, awaiter.steps[2])
      }
      enqueue(fulfilled ? ['settle', url, true] : ['settle', url, false, seed])
    } else {
      const [, , fulfilled, failure] = job
      events.push(job)
      if (fulfilled) {
        hub.steps.forEach(op => drive(hub, op))
        top.steps.forEach(op => drive(top, op))
        const published = cells.get(top.exports[0][1])
        completion = { status: 'ok', result: published }
        events.push(['publish', top.url, top.exports[0][0], top.exports[0][1], published])
      } else completion = { status: 'PromiseRejection', rejection: failure }
    }
    return { job, events, after: snapshot() }
  }
  const result = () => {
    need(!jobs.length && completion, 'pending intrinsic reaction')
    return { ...completion, effects: effects.map(effect => [...effect]) }
  }
  return { step, result }
}
