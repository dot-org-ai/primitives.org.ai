// Independent source-rule oracle. Uses authored ASTs, not target IR or parser.
const read = (env, exp) => {
  if (Number.isSafeInteger(exp)) return exp
  if (typeof exp === 'string' && env.has(exp)) return env.get(exp).value
  if (Array.isArray(exp) && exp[0] === 'call') {
    const fn=env.get(exp[1])?.reader
    if(fn && Number.isSafeInteger(fn.value))return fn.value
    throw Error('Outside modeled lexical reader')
  }
  if (Array.isArray(exp) && exp[0] === '<') return read(env, exp[1]) < read(env, exp[2])
  if (Array.isArray(exp) && exp[0] === '?') return read(env, exp[read(env, exp[1]) ? 2 : 3])
  if (Array.isArray(exp) && exp[0] === '+') {
    const value = read(env, exp[1]) + read(env, exp[2])
    if (Number.isSafeInteger(value)) return value
  }
  throw Error('Outside modeled scalar expression')
}

export function interpret(body, replies, mutant = '', frame = {}) {
  const { argument = 2, capture = 7, markers = [4, 3], reportCapture = false, reportAllocations = false } = frame
  const requests = [], events = [], allocations = []
  const normal = { kind: 'normal' }
  function block(statements, parent, iteration = null) {
    const env = new Map(parent)
    for (const [op, ...args] of statements) {
      let completion = normal
      if (op === 'let') env.set(args[0], { value: read(env, args[1]) })
      else if (op === 'closure' && Number.isSafeInteger(env.get(args[1])?.value)) {
        const reader=env.get(args[1])
        env.set(args[0],{reader})
        allocations.push({name:args[0],capture:reader.value,occurrence:requests.length})
      }
      else if (op === 'set' && env.has(args[0])) env.get(args[0]).value = read(env, args[1])
      else if (op === 'if') completion = block(read(env, args[0]) ? args[1] : args[2], env, iteration)
      else if (op === 'repeat') {
        const [limit, loop] = args
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > 3) throw Error('Outside modeled loop bound')
        for (let current = 1; current <= limit; current++) {
          completion = block(loop, env, current)
          if (completion.kind === 'break') { completion = normal; break }
          if (completion.kind === 'continue') completion = normal
          if (completion.kind !== 'normal') break
        }
      } else if ((op === 'break' || op === 'continue') && iteration !== null) completion = { kind: op }
      else if (op === 'await') {
        const [name, site] = args, index = requests.length
        const reply = replies[index]
        if (!reply || reply.site !== site || reply.occurrence !== index + 1) throw Error('Unexpected modeled await')
        requests.push(site)
        events.push({ site, iteration, occurrence: index + 1 })
        if (reply.fulfilled) { if (name !== null) env.set(name, { value: reply.value }) }
        else completion = { kind: 'throw', origin: 'fixture', site, value: reply.value }
      } else if (op === 'return') completion = { kind: 'return', value: read(env, args[0]) }
      else if (op === 'throw') completion = { kind: 'throw', origin: 'source', site: args[1], value: read(env, args[0]) }
      else if (op === 'try') {
        const [protectedBody, catcher, cleanup] = args
        completion = block(protectedBody, env, iteration)
        if (catcher && completion.kind === 'throw' && !(mutant === 'skip-fixture-catch' && completion.origin === 'fixture')) {
          completion = block(catcher[1], new Map([...env, [catcher[0], { value: completion.value }]]), iteration)
        }
        if (cleanup && !(mutant === 'skip-abrupt-cleanup' && completion.kind !== 'normal')) {
          const final = block(cleanup, env, iteration)
          if (final.kind !== 'normal' && !(mutant === 'keep-earlier-return' && completion.kind === 'return' && final.kind === 'return')) completion = final
        }
      } else throw Error('Outside modeled statement')
      if (completion.kind !== 'normal') return completion
    }
    return normal
  }
  const x = { value: capture }
  const completion = block(body, new Map([['delta', { value: argument }], ['x', x]]))
  if (requests.length !== replies.length) throw Error('Unconsumed modeled reply')
  const output = completion.kind === 'return' ? completion.value : undefined
  return { requests, events, checkpoints: requests.map(() => [...markers]), completion, observed: output === undefined ? [...markers] : [...markers, output, output], output, ...(reportCapture ? { capture: x.value } : {}), ...(reportAllocations ? { allocations } : {}) }
}

const next = ['let', 'next', ['+', 'delta', 1]]
const body = [['await', 'reply', 1], ['throw', ['+', 'next', 'reply'], 1]]
export const programs = {
  'handler-composition': [next, ['try', [
    ['try', body, null, [['await', 'inner', 2], ['return', ['+', 'next', 'inner']]]],
  ], null, [['await', 'outer', 3], ['return', ['+', ['+', 'next', 'outer'], 1]]]]],
  'legacy-graph': [next, ['try', body,
    ['error', [['await', 'transform', 2], ['return', ['+', ['+', 'error', 'transform'], 1]]]], null]],
}

export const cases = [
  ['handler-composition', 'throw', [4, 5, 2], []],
  ['handler-composition', 'inner-reject', [4, 11, 2], [2]],
  ['handler-composition', 'outer-reject', [4, 5, 13], [3]],
  ['legacy-graph', 'fixture', [7, 2], [1]],
  ['legacy-graph', 'source', [4, 2], []],
]
