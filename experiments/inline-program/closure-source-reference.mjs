// Independent source-rule oracle. Uses authored ASTs, not target IR or parser.
const read = (env, exp) => {
  if (Number.isSafeInteger(exp)) return exp
  if (typeof exp === 'string' && env.has(exp)) return env.get(exp)
  if (Array.isArray(exp) && exp[0] === '+') {
    const value = read(env, exp[1]) + read(env, exp[2])
    if (Number.isSafeInteger(value)) return value
  }
  throw Error('Outside modeled scalar expression')
}

export function interpret(body, replies, mutant = '') {
  const requests = []
  const normal = { kind: 'normal' }
  function block(statements, parent) {
    const env = new Map(parent)
    for (const [op, ...args] of statements) {
      let completion = normal
      if (op === 'let') env.set(args[0], read(env, args[1]))
      else if (op === 'await') {
        const [name, site] = args, index = requests.length
        const reply = replies[index]
        if (!reply || reply.site !== site) throw Error('Unexpected modeled await')
        requests.push(site)
        if (reply.fulfilled) env.set(name, reply.value)
        else completion = { kind: 'throw', origin: 'fixture', site, value: reply.value }
      } else if (op === 'return') completion = { kind: 'return', value: read(env, args[0]) }
      else if (op === 'throw') completion = { kind: 'throw', origin: 'source', site: args[1], value: read(env, args[0]) }
      else if (op === 'try') {
        const [protectedBody, catcher, cleanup] = args
        completion = block(protectedBody, env)
        if (catcher && completion.kind === 'throw' && !(mutant === 'skip-fixture-catch' && completion.origin === 'fixture')) {
          completion = block(catcher[1], new Map([...env, [catcher[0], completion.value]]))
        }
        if (cleanup && !(mutant === 'skip-abrupt-cleanup' && completion.kind !== 'normal')) {
          const final = block(cleanup, env)
          if (final.kind !== 'normal' && !(mutant === 'keep-earlier-return' && completion.kind === 'return' && final.kind === 'return')) completion = final
        }
      } else throw Error('Outside modeled statement')
      if (completion.kind !== 'normal') return completion
    }
    return normal
  }
  const completion = block(body, new Map([['delta', 2]]))
  if (requests.length !== replies.length) throw Error('Unconsumed modeled reply')
  const output = completion.kind === 'return' ? completion.value : undefined
  return { requests, checkpoints: requests.map(() => [4, 3]), completion, observed: output === undefined ? [4, 3] : [4, 3, output, output], output }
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
