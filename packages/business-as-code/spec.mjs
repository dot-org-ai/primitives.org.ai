import { resolveOutcomeAmount } from './src/finance/outcome-contract.ts'

export default [
  {
    id: 'outcome-quote',
    given: 'a service offers a free trial and a paid review in either catalog order',
    when: 'the invocation requests a price for its selected tier',
    then: 'only a known tier yields a quote with the exact minor units and currency',
    domains: { selected: [null, 'trial', 'review', 'retired'], reverse: [false, true] },
    model: ({ selected }) => {
      if (selected === 'trial') return { amount: '0', currency: 'USD' }
      if (selected === 'review') return { amount: '2500', currency: 'EUR' }
      return null
    },
    observe: async ({ selected, reverse }) => {
      const tiers = [
        { id: 'trial', amount: 0n },
        { id: 'review', amount: 2500n, currency: 'EUR' },
      ]
      const quote = resolveOutcomeAmount({
        $id: 'quote-1',
        $type: 'OutcomeContract',
        buyer: 'client',
        seller: 'reviewer',
        serviceRef: 'review',
        predicate: { kind: 'human-sign', signerRoles: ['client'] },
        timeoutDays: 7,
        tiers: reverse ? tiers.reverse() : tiers,
        ...(selected !== null && { selectedTierId: selected }),
      })
      return quote ? { amount: quote.amount.toString(), currency: quote.currency } : null
    },
  },
]
