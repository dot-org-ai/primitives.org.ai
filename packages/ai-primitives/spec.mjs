import { assemble } from './src/assembly.ts'
import { isolatedApproval, resume, scopedRead } from './assembly-contracts.mjs'
import { effects } from './effects-contract.mjs'

export default [
  resume,
  effects,
  scopedRead,
  isolatedApproval,
  {
    id: 'scoped-operation',
    given: 'a selected operation and a private host binding with a revocable grant',
    when: 'an agent lists operations then invokes one after a possible grant change',
    then: 'only the selected and currently granted operation runs and discovery reveals no private fields',
    domains: {
      requested: ['Listing.read', 'Bookmark.save', 'Unknown'],
      discovery: [true, false],
      invocation: [true, false],
      tenant: ['a', 'b'],
    },
    model({ requested, discovery, invocation, tenant }) {
      const allowed = requested === 'Listing.read' && invocation
      return {
        listed: discovery ? [{ id: 'Listing.read', version: 'v1' }] : [],
        calls: allowed ? [tenant] : [],
        outcome: allowed ? 'R1' : 'operation_unavailable',
      }
    },
    async observe({ requested, discovery, invocation, tenant }) {
      const calls = []
      const binding = (id) => ({
        id,
        version: 'v1',
        private: 'hidden',
        async execute() {
          calls.push(tenant)
          return 'R1'
        },
      })
      let access = discovery
      const api = assemble(
        [{ id: 'Listing.read', version: 'v1' }],
        [binding('Listing.read'), binding('Bookmark.save')],
        async () => access
      )
      const listed = await api.list()
      access = invocation
      const outcome = await api.invoke(requested, { tenant: 'untrusted' }).catch((e) => e.message)
      return { listed, outcome, calls }
    },
  },
  {
    id: 'release-bindings',
    given: 'a release requiring one specific operation version',
    when: 'the host resolves providers before accepting calls',
    then: 'only one matching provider for one unambiguous declaration is valid',
    domains: { version: ['v1', 'v2'], providers: [0, 1, 2], declarations: [1, 2] },
    model: ({ version, providers, declarations }) =>
      version === 'v1' && providers === 1 && declarations === 1,
    observe({ version, providers, declarations }) {
      const ref = { id: 'Repository.read', version: 'v1' }
      const binding = { ...ref, version, async execute() {} }
      try {
        assemble(Array(declarations).fill(ref), Array(providers).fill(binding), () => true)
        return true
      } catch (error) {
        if (
          !['invalid_binding', 'invalid_operation', 'unresolved_operation'].includes(error.message)
        )
          throw error
        return false
      }
    },
  },
]
