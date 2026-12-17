import { requiresReverify } from './src/v3/service/reverify-policy.ts'

export default [
  {
    id: 'service-verification-scope',
    given: 'a verified service requires reviewer signoff and read access only',
    when: 'a publisher edits its description, permissions or signoff requirement',
    then: 'changing permissions or signoff invalidates verification even alongside a copy edit',
    domains: {
      copyEdit: [false, true],
      permission: ['unchanged', 'remove', 'extend'],
      signer: ['reviewer', 'seller'],
    },
    model: ({ permission, signer }) => permission !== 'unchanged' || signer !== 'reviewer',
    observe: async ({ copyEdit, permission, signer }) => {
      const verified = {
        description: 'Check a listing',
        binding: { cascade: [], toolPermissions: ['listings.read'] },
        outcomeContract: { predicate: { kind: 'human-sign', signerRoles: ['reviewer'] } },
      }
      const proposed = structuredClone(verified)
      if (copyEdit) proposed.description = 'Review one listing'
      if (permission === 'remove') proposed.binding.toolPermissions = []
      if (permission === 'extend') proposed.binding.toolPermissions.push('listings.write')
      proposed.outcomeContract.predicate.signerRoles = [signer]
      return requiresReverify(verified, proposed)
    },
  },
]
