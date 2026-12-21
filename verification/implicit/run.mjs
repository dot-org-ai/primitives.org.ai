// Single request per process. The local Test host supplies synthetic evidence and authority.
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { compile } from './compile.mjs'
import { readData } from './data.mjs'
import { grant } from './grant.mjs'

const { source, revision, op, input, fault } = JSON.parse(readFileSync(0, 'utf8'))
const compiled = compile(source)
if (compiled.contract.revision !== revision) throw Error('Contract revision mismatch')
const scenario = compiled.plan.cases.find((c) => c.name === op)
if (!scenario || scenario.steps.find((s) => s.phase === 'when')?.op !== op)
  throw Error('Undeclared operation')

let result
if (op === 'Entitlement.grant') {
  if (compiled.contract.uses[op].includes.length) throw Error('Unsupported grant result fields')
  const db = new DatabaseSync(process.argv[2])
  try {
    result = grant(db, input, () => {
      if (fault === 'before-commit') process.exit(75)
    })
    if (fault === 'after-commit') process.exit(76)
  } finally {
    db.close()
  }
} else result = readData(compiled, op, input)
console.log(JSON.stringify({ revision, result }))
