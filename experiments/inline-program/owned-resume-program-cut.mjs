import { exactProgramData as exact, boundedProgramNumber as number, decodeCompactProgram } from './closed-program-data.mjs'
export const ownedResumeProgramCutFormat = 'portable-program/closed-linked-owned-resume/1'
export const ownedResumeLinkedFormat = 'portable-linked-module-owned-class-array-composition/5'
const entry = './entry.mjs', id = name => entry + ':' + name
const point = id('point'), empty = id('empty'), hole = id('hole'), omitted = id('omitted'), withHole = id('withHole')
const result = ['withHole', 'number'], effects = [['observe', 'number', 3]], rejection = ['intrinsic-rejection', 'number']
const limits = { modules: 1, instructions: 12, intrinsicAwaits: 1, jobs: 3, instances: 1, arrays: 2, arraySlots: 1 }
const dependencies = []
const site = 6
const fail = why => { throw Error('Invalid owned resume Program: ' + why) }
const need = (ok, why) => { if (!ok) fail(why) }
const num = value => ['number', value]
const parameter = index => ['parameter', index]
const add = (...operands) => operands.reduce((a, b) => ['add', a, b])
const bounded = body => ['bounded-ordinary-expression', body]
const undef = value => value === undefined ? { kind:'undefined' } : value

// A subset of existing v5, deliberately not a general class/array reader.
function admit(program) {
  const steps = program?.modules?.[0]?.steps
  const seed = steps?.[2]?.[3], mutation = steps?.[7]?.[1]?.[3]?.[1]
  const fulfilled = steps?.[site]?.[1], payload = steps?.[site]?.[2]
  const before = [steps?.[5]?.[1]?.[3]?.[0]?.[1], steps?.[5]?.[1]?.[3]?.[1]?.[1]]
  const after = [steps?.[10]?.[1]?.[3]?.[0]?.[1], steps?.[10]?.[1]?.[3]?.[1]?.[1]]
  need([seed, mutation, payload, ...before, ...after].every(number) && typeof fulfilled === 'boolean', 'unsupported numeric literal or intrinsic')
  const member = args => ['observe', ['owned-member-call', point, 'size', args.map(num)]]
  const spread = (cell, array) => ['init', cell, ['owned-spread-call', id('pair'),
    [['owned-property', point, 'raw'], ['owned-array-spread', array]]]]
  need(exact(program, { format: ownedResumeLinkedFormat, entry, modules: [{
    url: entry, requests: [], cells: [['Point', true], ['empty', false], ['hole', false], ['omitted', false],
      ['pair', true], ['point', false], ['withHole', false]].map(([name, mutable]) => [id(name), mutable]),
    aliases: [], namespaces: [], exports: [['omitted', omitted], ['withHole', withHole]],
    steps: [
      ['owned-class-def', id('Point'), bounded(['block', ['receiver-set', 'raw', ['argument']], num(0)]),
        [['size', [...bounded(add(['receiver-read', 'raw'], parameter(0), parameter(1))), 2]]]],
      ['owned-record-def', id('pair'), 'ordinary', [...bounded(add(parameter(0), parameter(0), parameter(1), ['arguments-length'])),
        'owned-default-pair', add(parameter(0), num(3)), num(4)]],
      ['owned-class-construct', point, id('Point'), seed],
      ['owned-array-def', empty, []],
      ['owned-array-def', hole, [['hole']]],
      member(before),
      ['promise-await', fulfilled, payload],
      ['owned-set-effect', ['owned-set', point, 'raw', num(mutation)]],
      spread(omitted, empty), spread(withHole, hole),
      member(after),
      ['observe', ['cell', withHole]],
    ],
  }] }), 'unsupported class/field/array/scope/order profile')
}

export function readOwnedResumeProgramCut(bytes) {
  const packet = decodeCompactProgram(bytes, fail)
  admit(packet?.program)
  need(exact(packet, { format: ownedResumeProgramCutFormat, result, rejection, effects, dependencies, limits, program: packet.program }),
    'unsupported result, effect menu, dependency or budget')
  return packet
}

export function encodeOwnedResumeProgramCut(program) {
  admit(program)
  const bytes = new TextEncoder().encode(JSON.stringify({ format: ownedResumeProgramCutFormat, result, rejection, effects, dependencies, limits, program }))
  readOwnedResumeProgramCut(bytes)
  return bytes
}

export function createOwnedResumeProgramReference(bytes) {
  const { program } = readOwnedResumeProgramCut(bytes), steps = program.modules[0].steps
  const cells = new Map(), handles = new WeakMap(), effects = [], jobs = [['start', entry]]
  let pc = 0, suspension, terminal, records = 0
  const atom = cell => cells.has(cell) ? ['number', cells.get(cell)] : ['uninitialized']
  const snapshot = () => ({
    suspended: suspension ? [...suspension] : null, queue: jobs.map(job => [...job]),
    receiverField: cells.get(point)?.get('raw'),
    arrays: [empty, hole].filter(cell => cells.has(cell)).map(cell => [cell, cells.get(cell).length]),
    outputs: [omitted, withHole].map(cell => [cell, atom(cell)]),
    publishable: terminal?.status === 'ok',
  })
  // Restricted typed arithmetic shares one evaluator for class methods and
  // array-spread defaults. Actual arity and initialized formal cells differ.
  const evaluate = ([tag, a, b], frame) => {
    if (tag === 'number') return a
    if (tag === 'receiver-read') return frame.receiver.get(a)
    if (tag === 'parameter') return frame.formals[a]
    if (tag === 'arguments-length') return frame.count
    need(tag === 'add', 'unsupported arithmetic')
    const value = evaluate(a, frame) + evaluate(b, frame)
    need(Number.isSafeInteger(value), 'numeric bound')
    return value
  }
  function step() {
    const job = jobs.shift()
    if (!job) return null
    const events = []
    const enqueue = next => { jobs.push(next); events.push(['enqueue', ...next]) }
    const valueOf = operand => {
      const [tag, a, b, c] = operand
      if (tag === 'cell') return cells.get(a)
      if (tag === 'owned-member-call') {
        const receiver = cells.get(a)
        const definition = cells.get(id('Point'))
        events.push(['member-reference', a, handles.get(receiver), b])
        return evaluate(definition[3].find(([name]) => name === b)[1][1],
          { receiver, formals: c.map(x => evaluate(x, {})) })
      }
      if (tag === 'owned-spread-call') {
        const [field, spread] = b, receiver = cells.get(field[1]), array = cells.get(spread[1])
        // A fresh private cursor reads the retained original allocation.
        const actual = [receiver.get(field[2])], expanded = []
        for (let cursor = 0; cursor < array.length; cursor++) expanded.push(array.slots.get(cursor))
        actual.push(...expanded)
        events.push(['spread', spread[1], expanded.map(undef)])
        const [, expression, , second, first] = cells.get(a)[3]
        const frame = { formals:[...actual], count:actual.length }
        if (frame.formals[0] === undefined) frame.formals[0] = evaluate(first, frame)
        if (frame.formals[1] === undefined) frame.formals[1] = evaluate(second, frame)
        const returned = evaluate(expression, frame)
        events.push(['call', a, actual.map(undef), returned])
        return returned
      }
      fail('unadmitted value operation')
    }
    const drive = op => {
      const [tag, cell, value, argument] = op
      if (tag === 'owned-class-def' || tag === 'owned-record-def') cells.set(cell, op)
      else if (tag === 'owned-class-construct') {
        const receiver = new Map()
        handles.set(receiver, ++records)
        receiver.set(cells.get(value)[2][1][1][1], argument)
        cells.set(cell, receiver)
        events.push(['receiver-allocate', cell, handles.get(receiver), argument])
      } else if (tag === 'owned-array-def') {
        const array = {length:value.length,slots:new Map()}
        cells.set(cell, array)
        events.push(['array-allocate', cell, array.length])
      } else if (tag === 'owned-set-effect') {
        const [, owner, key, newValue] = cell, receiver = cells.get(owner)
        const newNumber = evaluate(newValue, {})
        receiver.set(key, newNumber)
        events.push(['receiver-write', owner, handles.get(receiver), key, newNumber])
      } else if (tag === 'observe') {
        const effect = ['observe', entry, valueOf(cell)]
        effects.push(effect)
        events.push(effect)
      } else if (tag === 'init') {
        const scalar = valueOf(value)
        cells.set(cell, scalar)
        events.push(['scalar-init', cell, scalar])
      } else fail('unadmitted statement operation')
    }
    if (job[0] === 'start') {
      while (steps[pc][0] !== 'promise-await') drive(steps[pc++])
      const [, fulfilled, scalar] = steps[pc]
      suspension = [entry, pc++, 1]
      events.push(['open', ...suspension])
      enqueue(['resume', entry, fulfilled, scalar])
    } else if (job[0] === 'resume') {
      const [, , fulfilled, scalar] = job
      events.push(['resume', ...suspension, fulfilled])
      suspension = undefined
      if (fulfilled) while (pc < steps.length) drive(steps[pc++])
      enqueue(fulfilled ? ['settle', entry, true] : ['settle', entry, false, scalar])
    } else {
      const [, , fulfilled, scalar] = job
      events.push(job)
      terminal = fulfilled ? { status: 'ok', result: cells.get(withHole) } : { status: 'SourceThrow', rejection: scalar }
      if (fulfilled) events.push(['publish', withHole, terminal.result])
    }
    return { job, events, after: snapshot() }
  }
  const result = () => {
    need(terminal && !jobs.length, 'pending owned continuation')
    return { ...terminal, effects: effects.map(e => [...e]) }
  }
  return { step, result }
}
