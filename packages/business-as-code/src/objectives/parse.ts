import type { Objective, ObjectiveGraph, ObjectiveKeyResult } from './index.js'

type Owner = Pick<Objective, 'level' | 'owner' | 'actor'>

interface Draft {
  id: string
  objective: string
  owner?: Owner
  keyResults: ObjectiveKeyResult[]
  contributesTo?: string[]
  dependsOn?: string[]
}

export const levels = ['studio', 'portfolio', 'startup', 'team', 'role', 'service'] as const

// A value starts at `\S`, so a long run of blanks can be read in one way only
const heading = /^Objective ([A-Za-z][\w.-]*):\s+(\S.*)$/
const owner = new RegExp(`^Owner:\\s+(${[...levels, 'agent', 'human'].join('|')})\\s+(\\S.*)$`)
const link = /^(Contributes to|Depends on):\s+(\S.*)$/
const result =
  /^Key result ([A-Za-z][\w.-]*):\s+(\S.*?) at (least|most) (-?\d+(?:\.\d+)?)(%)?(?: over (\d+) observations?)?$/

/** Internal syntax pass. The public parser validates references and policy as well. */
export function readObjectives(text: string): ObjectiveGraph {
  let period: string | undefined
  let current: Draft | undefined
  const objectives: Objective[] = []
  let line = 0
  function fail(message: string): never {
    throw new SyntaxError('OKR line ' + line + ': ' + message)
  }
  function finish() {
    if (!current) return
    if (!current.owner) return fail('missing Owner for ' + current.id)
    const { owner: scope, ...fields } = current
    objectives.push({ ...fields, ...scope })
  }

  for (const raw of text.split(/\r\n?|\n/)) {
    line++
    const input = raw.trim()
    if (!input || input.startsWith('#')) continue
    if (!period) {
      period = /^Period:\s+(\S.*)$/.exec(input)?.[1]
      if (!period) fail('expected Period')
      continue
    }
    const title = heading.exec(input)
    if (title) {
      finish()
      current = { id: title[1]!, objective: title[2]!, keyResults: [] }
      continue
    }
    if (!current) return fail('expected Objective')
    const scope = owner.exec(input)
    if (scope) {
      if (current.owner) fail('duplicate Owner')
      const level = scope[1]!
      const name = scope[2]!
      current.owner =
        level === 'agent' || level === 'human'
          ? { level: 'role', owner: name, actor: level }
          : { level: level as Owner['level'], owner: name }
      continue
    }
    const refs = link.exec(input)
    if (refs) {
      const field = refs[1] === 'Contributes to' ? 'contributesTo' : 'dependsOn'
      if (current[field]) fail('duplicate ' + refs[1])
      current[field] = refs[2]!.split(',').map((id) => id.trim())
      continue
    }
    const kr = result.exec(input)
    if (!kr || /\bat (least|most)\b/.test(kr[2]!)) return fail('unrecognized objective statement')
    // Round once. 99.9 / 100 would incorrectly exclude a reading of 0.999.
    const value = Number(kr[4]! + (kr[5] ? 'e-2' : ''))
    current.keyResults.push({
      id: kr[1]!,
      metric: kr[2]!.trim(),
      ...(kr[5] && { unit: 'percent' as const }),
      ...(kr[3] === 'least' ? { atLeast: value } : { atMost: value }),
      ...(kr[6] && { minObservations: Number(kr[6]) }),
    })
  }
  finish()
  if (!period) return fail('expected Period')
  return { $type: 'ObjectiveGraph', period, objectives }
}
