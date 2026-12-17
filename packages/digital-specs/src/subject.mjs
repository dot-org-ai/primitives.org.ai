import { createHash } from 'node:crypto'
import { checkFeature, replayFeature } from './finite.mjs'
import { canonical, summarize } from './verify.mjs'

// Public checksums detect mismatched records. They cannot establish who observed them.
function digest(parts) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

function snapshot(profile, subject) {
  if (typeof profile !== 'string') throw Error('Expected a feature profile')
  const value = canonical(subject)
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.keys(value).length)
    throw Error('Expected a nonempty JSON subject')
  return { subject: value, scope: digest(['digital-specs/subject@1', profile, value]) }
}

function bind(rows, kind, scope) {
  return rows.map((row) => ({ ...row, binding: digest([scope, kind, canonical(row)]) }))
}

function unbind(rows, kind, scope) {
  if (!Array.isArray(rows)) throw Error('Expected scoped ' + kind)
  const keys = kind === 'claims' ? 'expected,id,input' : 'actual,id'
  return rows.map((record) => {
    const { binding, ...row } = record ?? {}
    if (typeof row.id !== 'string' || Object.keys(row).join(',') !== keys)
      throw Error('Malformed scoped ' + kind)
    if (binding !== digest([scope, kind, row])) throw Error('Invalid ' + kind + ' binding')
    return row
  })
}

/** Pin the caller's subject before running any observer. */
export async function checkSubject(profile, properties, subject) {
  const pinned = snapshot(profile, subject)
  const { replay, ...result } = await checkFeature(profile, properties)
  return {
    ...result,
    replay: {
      ...pinned,
      claims: bind(replay.claims, 'claims', pinned.scope),
      observations: bind(replay.observations, 'observations', pinned.scope),
    },
  }
}

/** Supply the approved profile and subject independently of this unsigned replay. */
export function replaySubject(profile, subject, replay) {
  const { scope } = snapshot(profile, subject)
  const data = canonical(replay)
  if (data?.scope !== scope || snapshot(profile, data.subject).scope !== scope)
    throw Error('Mismatched subject or profile')
  const result = replayFeature(profile, {
    claims: unbind(data.claims, 'claims', scope),
    observations: unbind(data.observations, 'observations', scope),
  })
  const properties = new Map()
  for (const check of result.checks) {
    const id = check.id.slice(0, check.id.lastIndexOf('/'))
    if (!properties.has(id)) properties.set(id, [])
    properties.get(id).push(check)
  }
  const coverage = Array.from(properties, ([id, checks]) => ({
    id,
    status: summarize(checks).status,
    assignments: checks.length,
  }))
  return { ...result, coverage }
}
