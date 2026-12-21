import { exactProgramData as exact, boundedProgramNumber as number, decodeCompactProgram } from './closed-program-data.mjs'
export const ownedResumeProgramCutFormat = 'portable-program/closed-linked-owned-resume/1'
export const ownedResumeLinkedFormat = 'portable-linked-module-owned-class-array-composition/5'
export const ownedMultiResumeProgramCutFormat = 'portable-program/closed-linked-owned-multi-resume/1'
export const ownedMultiResumeLinkedFormat = 'portable-linked-module-owned-class-array-composition/6'
const entry = './entry.mjs', id = name => entry + ':' + name
const point = id('point')
const rejection = ['intrinsic-rejection', 'number'], dependencies = []
const formats = new Map([
  [ownedResumeProgramCutFormat, { linked: ownedResumeLinkedFormat, arrays: [['empty', []], ['hole', [['hole']]]],
    outputs: ['omitted', 'withHole'], sites: [6], effects: [['observe', 'number', 3]],
    limits: { modules: 1, instructions: 12, intrinsicAwaits: 1, jobs: 3, instances: 1, arrays: 2, arraySlots: 1 } }],
  [ownedMultiResumeProgramCutFormat, { linked: ownedMultiResumeLinkedFormat, arrays: [['hole', [['hole']]]],
    outputs: ['latest'], sites: [5, 8], effects: [['observe', 'number', 4]],
    limits: { modules: 1, instructions: 13, intrinsicAwaits: 2, jobs: 4, instances: 1, arrays: 1, arraySlots: 1 } }],
])
const fail = why => { throw Error('Invalid owned resume Program: ' + why) }
const need = (ok, why) => { if (!ok) fail(why) }
const num = value => ['number', value]
const parameter = index => ['parameter', index]
const add = (...operands) => operands.reduce((a, b) => ['add', a, b])
const bounded = body => ['bounded-ordinary-expression', body]
const undef = value => value === undefined ? { kind:'undefined' } : value

// The descriptors vary only the fixed local phase ordering, typed literal
// operands and scalar port. Both use the same lexical and owned operations.
function admit(program, profile) {
  need(profile && profile.linked === program?.format, 'unsupported owned profile')
  const steps = program?.modules?.[0]?.steps, { sites, arrays, outputs, limits } = profile
  const seed = steps?.[2]?.[3], multi = sites.length > 1
  const members = [sites[0] - 1, limits.instructions - 2].map(i => [
    steps?.[i]?.[1]?.[3]?.[0]?.[1], steps?.[i]?.[1]?.[3]?.[1]?.[1],
  ])
  const stages = sites.map(site => {
    const [, fulfilled, payload] = steps?.[site] ?? []
    const value = steps?.[site + 1]?.[1]?.[3]?.[1]
    need(typeof fulfilled === 'boolean' && number(payload) && number(value), 'unsupported literal intrinsic or write')
    return [['promise-await', fulfilled, payload], ['owned-set-effect', ['owned-set', point, 'raw', num(value)]]]
  })
  need([seed, ...members.flat()].every(number), 'unsupported numeric constructor or method operand')
  const member = args => ['observe', ['owned-member-call', point, 'size', args.map(num)]]
  const spread = array => ['owned-spread-call', id('pair'), [['owned-property', point, 'raw'], ['owned-array-spread', id(array)]]]
  const names = [['Point', true], ['pair', true], ['point', false],
    ...arrays.map(([name]) => [name, false]), ...outputs.map(name => [name, false])]
  const last = outputs.at(-1)
  const ordered = [
    ['owned-class-def', id('Point'), bounded(['block', ['receiver-set', 'raw', ['argument']], num(0)]),
      [['size', [...bounded(add(['receiver-read', 'raw'], parameter(0), parameter(1))), 2]]]],
    ['owned-record-def', id('pair'), 'ordinary', [...bounded(add(parameter(0), parameter(0), parameter(1), ['arguments-length'])),
      'owned-default-pair', add(parameter(0), num(3)), num(4)]],
    ['owned-class-construct', point, id('Point'), seed],
    ...arrays.map(([name, slots]) => ['owned-array-def', id(name), slots]),
    member(members[0]), ...stages[0],
    ...(multi ? [['observe', spread('hole')], ...stages[1]] : [['init', id('omitted'), spread('empty')]]),
    ['init', id(last), spread('hole')], member(members[1]), ['observe', ['cell', id(last)]],
  ]
  need(ordered.length === limits.instructions && exact(program, { format: profile.linked, entry, modules: [{
    url: entry, requests: [], cells: names.sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0).map(([name, mutable]) => [id(name), mutable]),
    aliases: [], namespaces: [], exports: outputs.map(name => [name, id(name)]), steps: ordered,
  }] }), 'unsupported class/field/array/scope/order profile')
}

function packetFor(program, format, profile) {
  return { format, result: [profile.outputs.at(-1), 'number'], rejection, effects: profile.effects, dependencies,
    limits: profile.limits, program }
}

export function readOwnedResumeProgramCut(bytes) {
  const packet = decodeCompactProgram(bytes, fail)
  const profile = formats.get(packet?.format)
  admit(packet?.program, profile)
  need(exact(packet, packetFor(packet.program, packet.format, profile)), 'unsupported result, effect menu, dependency or budget')
  return packet
}

export function encodeOwnedResumeProgramCut(program, format = ownedResumeProgramCutFormat) {
  const profile = formats.get(format)
  admit(program, profile)
  const bytes = new TextEncoder().encode(JSON.stringify(packetFor(program, format, profile)))
  readOwnedResumeProgramCut(bytes)
  return bytes
}

export function createOwnedResumeProgramReference(bytes) {
  const { program, format } = readOwnedResumeProgramCut(bytes), steps = program.modules[0].steps
  const { arrays, outputs, sites, limits } = formats.get(format), resultCell = id(outputs.at(-1))
  const cells = new Map(), handles = new WeakMap(), effects = [], jobs = [{ job:['start', entry] }]
  let pc = 0, suspension, terminal, records = 0, occurrence = 0, fuel = limits.instructions, jobFuel = limits.jobs
  const atom = cell => cells.has(cell) ? ['number', cells.get(cell)] : ['uninitialized']
  const snapshot = () => ({
    suspended: suspension ? [...suspension] : null, queue: jobs.map(({ job }) => [...job]),
    receiverField: cells.get(point)?.get('raw'),
    arrays: arrays.map(([name]) => id(name)).filter(cell => cells.has(cell)).map(cell => [cell, cells.get(cell).length]),
    outputs: outputs.map(id).map(cell => [cell, atom(cell)]),
    ...(sites.length > 1 ? { pc } : {}),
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
    const request = jobs.shift()
    if (!request) return null
    const { job, location } = request
    need(jobFuel-- > 0, 'aggregate job fuel exhausted')
    const events = []
    const enqueue = (next, location) => { jobs.push({ job:next, location }); events.push(['enqueue', ...next]) }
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
      need(fuel-- > 0, 'aggregate instruction fuel exhausted')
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
    const driveUntilAwaitOrReturn = () => {
      while (pc < steps.length && steps[pc][0] !== 'promise-await') drive(steps[pc++])
      if (pc === steps.length) {
        enqueue(['settle', entry, true])
        return
      }
      need(fuel-- > 0 && sites[occurrence] === pc, 'aggregate await fuel or PC mismatch')
      const [, fulfilled, scalar] = steps[pc]
      suspension = [entry, pc++, ++occurrence]
      events.push(['open', ...suspension])
      enqueue(['resume', entry, fulfilled, scalar], [...suspension])
    }
    if (job[0] === 'start') driveUntilAwaitOrReturn()
    else if (job[0] === 'resume') {
      const [, owner, fulfilled, scalar] = job
      need(suspension && exact(location, suspension) && owner === suspension[0] &&
        pc === suspension[1] + 1 && occurrence === suspension[2], 'stale owner, site, occurrence or PC')
      events.push(['resume', ...suspension, fulfilled])
      suspension = undefined
      if (fulfilled) driveUntilAwaitOrReturn()
      else enqueue(['settle', entry, false, scalar])
    } else {
      const [, , fulfilled, scalar] = job
      events.push(job)
      terminal = fulfilled ? { status: 'ok', result: cells.get(resultCell) } : { status: 'SourceThrow', rejection: scalar }
      if (fulfilled) events.push(['publish', resultCell, terminal.result])
    }
    return { job, events, after: snapshot() }
  }
  const result = () => {
    need(terminal && !jobs.length, 'pending owned continuation')
    return { ...terminal, effects: effects.map(e => [...e]) }
  }
  return { step, result }
}
