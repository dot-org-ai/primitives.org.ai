import { days } from './contract.mjs'

const present = (value) => typeof value === 'string' && value.trim().length > 0
const date = (day) => Number.isSafeInteger(day) && day >= 0

function freshness(record, today, maxAge) {
  if (!date(record?.day) || !present(record.source)) return 'unknown'
  if (record.day > today) return 'conflict'
  return today - record.day > days(maxAge) ? 'stale' : 'ok'
}

// A deliberately narrow offline example. Provider observations are fixture inputs.
function checkAddress(use, input) {
  const { address, day } = input
  if (!present(address) || !/^[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+$/.test(address))
    return { status: 'invalid' }
  const provider = use.defaults.provider
  const evidence = Object.hasOwn(input, provider) && input[provider]
  if (!present(evidence?.address) || typeof evidence.deliverable !== 'boolean')
    return { status: 'unknown' }
  if (evidence.address !== address) return { status: 'conflict' }
  const status = freshness(evidence, day, use.ensures.maxAge)
  if (status !== 'ok') return { status }
  return evidence.deliverable ? { status, address, evidence } : { status: 'rejected' }
}

function enrich(uses, input) {
  const use = uses['Company.enrich']
  if (!present(input.domain) || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(input.domain))
    return { status: 'invalid' }
  const provider = use.defaults.provider
  const row = input.index
  const record =
    provider === 'directory'
      ? input.directory
      : provider === 'index' && row
        ? {
            domain: row.host,
            employees: row.size,
            email: row.contact,
            day: row.asOf,
            source: row.ref,
          }
        : null
  if (!record) return { status: 'unknown' }
  const { domain, employees, email, day, source } = record
  if (domain !== input.domain) return { status: 'conflict' }
  if (!Number.isSafeInteger(employees) || employees < 0) return { status: 'invalid' }
  const status = freshness(record, input.day, use.ensures.maxAge)
  if (status !== 'ok') return { status }
  const mail = checkAddress(uses['Company.email'], { ...input, address: email })
  if (mail.status !== 'ok') return { status: mail.status }
  return {
    status,
    company: { domain, employees, email },
    provider,
    day,
    source,
    mail: mail.evidence,
  }
}

export function readData({ contract, plan }, id, input) {
  const step = plan.cases.find((c) => c.name === id)?.steps.find((s) => s.phase === 'when')
  const email = contract.uses['Company.email']
  if (email?.type !== 'VerifiedEmailAddress' || email.defaults.provider !== 'mail')
    throw Error('Unsupported email definition or adapter')
  if (step?.op === 'Company.enrich') {
    const use = contract.uses[id]
    if (
      !use.requires.validDomain ||
      use.includes.length !== 1 ||
      use.includes[0] !== 'Company.email' ||
      !['directory', 'index'].includes(use.defaults.provider)
    )
      throw Error('Unsupported company definition or adapter')
  }
  if (!date(input?.day)) return { status: 'invalid' }
  if (step?.op === 'Company.email') return checkAddress(contract.uses[id], input)
  if (step?.op === 'Company.enrich') return enrich(contract.uses, input)
  throw Error('Unsupported operation ' + id)
}
