import { URL } from 'node:url'
import { registerHooks } from 'node:module'
import {
  acceptance,
  appointments,
  deployment,
  deskHost,
  fulfill,
  knowledge,
  owner,
} from '../../verification/franchise/desk.mjs'

// Run against source before any package has been built.
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'business-as-code/franchise')
      return next(
        new URL('../business-as-code/src/franchise/index.ts', import.meta.url).href,
        context
      )
    if (specifier === 'business-as-code/finance')
      return next(
        new URL('../business-as-code/src/finance/books.ts', import.meta.url).href,
        context
      )
    return next(specifier, context)
  },
})
const { openOrganization } = await import('./src/franchise/index.ts').finally(() =>
  hook.deregister()
)

export default [
  {
    id: 'commitment-recovery',
    given: 'a buyer orders a support answer and the organization loses the collection reply',
    when: 'assignments, release, provider certainty, payment evidence and delivery time change across restart',
    then: 'recover the original terms with one charge or keep the obligation open and unearned',
    domains: {
      change: ['same', 'staff', 'release'],
      observation: ['receipt', 'unknown', 'other-key', 'wrong-amount', 'absent'],
      late: [true, false],
      operator: ['agent', 'human', 'unknown'],
    },
    model({ observation, late, operator }) {
      const delivered = observation === 'receipt' || observation === 'absent'
      return {
        charges: 1,
        status: delivered ? 'complete' : observation === 'unknown' ? 'waiting' : 'rejected',
        open: delivered ? 0 : 1,
        price: '250',
        earned: delivered ? '-250' : null,
        autonomy:
          !delivered || late || operator === 'human'
            ? 'fail'
            : operator === 'unknown'
            ? 'inconclusive'
            : 'pass',
      }
    },
    async observe({ change, observation, late, operator }) {
      const rows = []
      const journal = {
        read: () => rows,
        append(_key, rev, line) {
          if (rows.length !== rev) throw Error('Write conflict')
          rows.push(line)
        },
      }
      const start = Date.UTC(2026, 0, 1)
      let at = start,
        charges = 0,
        first = true,
        paid
      const host = deskHost(() => at, {
        async lookup({ charge }) {
          if (!charge || first || !paid) return 'absent'
          if (observation === 'unknown') return 'unknown'
          if (observation === 'other-key') return { ...paid, key: 'foreign' }
          if (observation === 'wrong-amount')
            return { ...paid, paid: { ...paid.paid, amount: '251' } }
          return paid
        },
        async perform(request) {
          const receipt = fulfill(request, at)
          if (!request.charge) return receipt
          if (observation !== 'absent' || !first) {
            charges++
            paid = { ...receipt, work: { mode: operator, minutes: operator === 'human' ? 5 : 0 } }
          }
          if (first) throw Error('Connection lost')
          return paid
        },
      })
      const open = () => openOrganization(journal, owner(1), host)
      const original = open()
      original.deploy(deployment(1))
      original.remember(knowledge(1))
      original.accept(acceptance('a'))
      try {
        await original.run('a')
      } catch (e) {
        if (e.message !== 'Connection lost') throw e
      }
      first = false
      at += late ? 310000 : 1000
      const replacement = open()
      if (change === 'staff') replacement.appoint(appointments(1, 2))
      if (change === 'release') {
        const next = deployment(1, 2)
        next.definition.offers.help.price.amount = '800'
        replacement.deploy(next)
      }
      let status
      try {
        status = await replacement.run('a')
      } catch (e) {
        if (e.message !== 'Unverified provider receipt') throw e
        status = 'rejected'
      }
      at = start + 400000
      const audit = open()
      const { orders, books } = audit.inspect()
      const { open: incomplete, autonomy } = audit.score('v1').total
      return {
        charges,
        status,
        open: incomplete,
        price: orders[0].accepted.terms.price.amount,
        earned: books.balances.find((row) => row.account === 'revenue')?.amount ?? null,
        autonomy,
      }
    },
  },
]
