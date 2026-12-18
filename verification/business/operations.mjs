// Trusted workspace adapter. No playbook imports or code from reports.
import { isDeepStrictEqual } from 'node:util'
import { evaluateOperations } from '../../packages/business-as-code/src/operations.ts'
import { MISSING, prepareProperties } from '../../packages/digital-specs/src/finite.mjs'
import { replaySubject } from '../../packages/digital-specs/src/subject.mjs'
import { canonical } from '../../packages/digital-specs/src/verify.mjs'

function obligations(model) {
  return new Map(
    Object.entries(model.parts).flatMap(([id, part]) =>
      part.checks.map((check) => [check, { id, kind: part.kind, requires: part.requires ?? [] }])
    )
  )
}

// Commit the owning part and its dependencies with every expected result.
// Only the observer is replaceable. Absent observers yield no evidence.
export function prepareOperations(model, name, requirements, observers = {}) {
  const owners = obligations(model)
  const contracts = requirements.map((contract) => {
    const obligation = owners.get(contract.id)
    if (!obligation) throw Error('Unknown check ' + contract.id)
    if (Object.hasOwn(contract.domains, 'obligation')) throw Error('Reserved domain obligation')
    return {
      ...contract,
      domains: { ...contract.domains, obligation: [obligation] },
      observe: Object.hasOwn(observers, contract.id) ? observers[contract.id] : () => MISSING,
    }
  })
  return prepareProperties([{ name, contracts }])
}

// The host supplies the reviewed subject and profiles independently. An
// omitted bundle leaves its checks missing. Never trust a saved verdict.
export function replayOperations(input, profiles, evidence) {
  const subject = canonical(input)
  const owners = obligations(subject.model)
  const results = []
  for (const name of Object.keys(evidence)) {
    if (!Object.hasOwn(profiles, name)) throw Error('Unexpected profile ' + name)
    const bundle = canonical(evidence[name])
    const checked = replaySubject(profiles[name], subject, bundle)
    for (const claim of bundle.claims) {
      const check = claim.id.slice(name.length + 1, claim.id.lastIndexOf('/'))
      const owner = owners.get(check)
      if (
        !claim.id.startsWith(name + '/') ||
        !owner ||
        !isDeepStrictEqual(claim.input.obligation, owner)
      )
        throw Error('Mismatched operating requirement ' + claim.id)
    }
    for (const { id, status } of checked.coverage)
      results.push({ id: id.slice(name.length + 1), status })
  }
  return { ...evaluateOperations(subject.model, results), attested: false }
}
