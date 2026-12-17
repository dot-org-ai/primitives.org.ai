import { typeProbe } from '../digital-specs/test/type-probe.mjs'

const domains = ['delivery', 'quality']
const correlations = ['order-1', 'order-2']
const examples = {}
for (const domain of domains) {
  for (const corr of correlations) {
    const prelude = `
      import { resolvePending, remint, type AuthorityGate, type Pending, type Passed,
        type Principal, type SerializedPassed, type TenantBound } from './src/index.js'
      type Tenant = Principal<'store'>
      declare const gate: AuthorityGate<'delivery', 'order-1', Tenant>
      declare const pending: Pending<'order-1', 'delivery'>
      declare const store: TenantBound<Tenant>
      declare const token: Passed<'${domain}', '${corr}', Tenant>
      declare const parked: SerializedPassed<'${domain}', '${corr}', Tenant>
    `
    examples[`resolve-${domain}-${corr}`] =
      prelude + 'resolvePending(pending, token, store, () => 1)'
    examples[`remint-${domain}-${corr}`] = prelude + 'remint(gate, parked)'
  }
}
const accepts = typeProbe(import.meta.url, examples)

const gateCases = {}
const seats = ['controller', 'finn']
const principals = ['here', 'elsewhere']
const competencies = ['money', 'quality']
for (const seat of seats)
  for (const principal of principals)
    for (const domain of competencies) {
      gateCases[[seat, principal, domain].join('-')] = `
    import { authorityGate, executor, tenant, type Principal, type Seat } from './src/index.js'
    declare const checker: Seat<'${seat}', '${domain}', Principal<'${principal}'>>
    authorityGate('money','invoice',tenant('here'),executor('finn'),checker)
  `
    }
const acceptsGate = typeProbe(import.meta.url, gateCases)

export default [
  {
    id: 'independent-approval',
    given: 'an agent submitting a payment and one candidate checker seat',
    when: 'a consumer constructs the payment authority gate',
    then: 'the checker must belong to this tenant, hold money authority and be distinct from the author',
    domains: { seat: seats, principal: principals, domain: competencies },
    model: ({ seat, principal, domain }) =>
      seat === 'controller' && principal === 'here' && domain === 'money',
    observe: ({ seat, principal, domain }) => acceptsGate([seat, principal, domain].join('-')),
  },
  {
    id: 'delivery-authority',
    given: 'a pending delivery and its authority gate for the first order',
    when: 'a caller resolves the delivery or restores a parked approval',
    then: 'the compiler requires both the delivery domain and the same order',
    domains: { domain: domains, corr: correlations },
    model: ({ domain, corr }) => {
      const allowed = domain === 'delivery' && corr === 'order-1'
      return { resolve: allowed, remint: allowed }
    },
    observe: async ({ domain, corr }) => ({
      resolve: accepts(`resolve-${domain}-${corr}`),
      remint: accepts(`remint-${domain}-${corr}`),
    }),
  },
]
