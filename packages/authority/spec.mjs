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

export default [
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
