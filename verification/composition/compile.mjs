// The compiler is deliberately outside the proof boundary. The consumer
// checks the bytes, including every operand, against its own pinned contract.
import { compile } from '../implicit/compile.mjs'
import registry from './catalog.json' with { type: 'json' }
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const bindings = new Map([
  ['npm', 1],
  ['gleif', 2],
])
const actions = ['stale', 'commit', 'conflict', 'replay']

export function compose(source, decisions, catalog = registry) {
  const compiled = compile(source, catalog)
  const { uses } = compiled.contract
  const operation = uses['Record.select']
  if (
    !operation ||
    Object.keys(uses).length !== 1 ||
    Object.keys(source).length !== 1 ||
    !bindings.has(operation.defaults.provider)
  )
    throw Error('unsupported composition')
  const binding = bindings.get(operation.defaults.provider)
  const keys = Array.from({ length: 8 }, (_, index) => index.toString(2).padStart(3, '0'))
  if (Object.keys(decisions).sort().join() !== keys.join()) throw Error('expected eight decisions')
  const cases = keys.map((k) => actions.indexOf(decisions[k]))
  if (cases.includes(-1)) throw Error('unsupported decision')
  // v1. The last two operands select the matched row and the stored reply.
  // Operand 1 means the current selection in both places.
  const program = Uint8Array.of(
    1,
    binding,
    16,
    17,
    18, // require active access, edition, resolve ID (or clear)
    19,
    20,
    21,
    ...cases, // read original, read head, dispatch
    22,
    0, // append matched row and issue its receipt
    23,
    0 // replay the stored reply
  )
  return { ...compiled, program }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 4) throw Error('Pass declaration and decision table paths')
  const read = (f) => JSON.parse(readFileSync(f, 'utf8'))
  const result = compose(read(process.argv[2]), read(process.argv[3]))
  console.log(JSON.stringify({ ...result, program: [...result.program] }))
}
