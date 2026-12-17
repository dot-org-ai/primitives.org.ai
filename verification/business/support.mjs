// Reviewer-owned operating model. Implementations cannot supply expected results.
import { defineOperations } from '../../packages/business-as-code/src/operations.ts'

const parts = {
  journal: { kind: 'system', checks: ['confirmation-log'] },
  authority: { kind: 'role', checks: ['customer-authority'] },
  desk: { kind: 'team', checks: ['specialist-review'], requires: ['authority'] },
  cutoff: { kind: 'function', checks: ['reopen-window'] },
  review: { kind: 'process', checks: ['review-first'], requires: ['desk'] },
  confirm: { kind: 'api', checks: ['confirm-answer'], requires: ['authority', 'journal'] },
  followup: { kind: 'workflow', checks: ['late-notice'], requires: ['journal', 'cutoff'] },
  support: { kind: 'service', checks: ['acceptance'], requires: ['review', 'confirm', 'followup'] },
  resolve: { kind: 'capability', checks: ['durable-credit'], requires: ['support'] },
}

export const model = defineOperations({
  id: 'support',
  version: '1',
  parts: {
    ...parts,
    helpdesk: { kind: 'offer', checks: ['customer-fee'], requires: ['resolve'] },
  },
})

const roles = ['customer', 'agent', 'reviewer']
const deliveries = [0, 1, 2]
// A late notice arrives on day eight for a problem that recurred on day three.
const reopen = [null, 3, 7, 8, 'late']

export function requirements(fee) {
  return [
    {
      id: 'confirmation-log',
      given: 'one answer with a stable confirmation ID',
      when: 'the customer confirmation arrives zero, one or two times',
      then: 'at most one confirmation is recorded for the answer',
      domains: { deliveries },
      model: ({ deliveries }) => (deliveries ? ['confirmation'] : []),
    },
    {
      id: 'customer-authority',
      given: 'a customer, support agent or reviewer',
      when: 'the participant asks to answer or confirm a ticket',
      then: 'staff can answer but only the customer can confirm',
      domains: { role: roles },
      model: ({ role }) => ({ answer: role !== 'customer', confirm: role === 'customer' }),
    },
    {
      id: 'specialist-review',
      given: 'a support team containing people and agents',
      when: 'a team member asks for the next routine or escalated ticket',
      then: 'a ticket awaiting specialist review goes only to a human',
      domains: { worker: ['human', 'agent'], escalated: [false, true] },
      model: ({ worker, escalated }) => (escalated && worker === 'agent' ? null : 'ticket'),
    },
    {
      id: 'reopen-window',
      given: 'a seven day resolution guarantee',
      when: 'a problem recurs near the end of the window',
      then: 'the seventh day counts and the eighth day falls outside the guarantee',
      domains: { day: [1, 6, 7, 8] },
      model: ({ day }) => [1, 6, 7].includes(day),
    },
    {
      id: 'review-first',
      given: 'an answer in preparation, review or delivery',
      when: 'a worker tries to deliver the answer or record acceptance',
      then: 'delivery follows review and acceptance follows delivery',
      domains: {
        from: ['DELIVERING', 'QUALITY_REVIEW', 'DELIVERED'],
        to: ['DELIVERED', 'ACCEPTED'],
      },
      model: ({ from, to }) => from === (to === 'DELIVERED' ? 'QUALITY_REVIEW' : 'DELIVERED'),
    },
    {
      id: 'confirm-answer',
      given: 'a confirmation endpoint bound to the customer’s ticket',
      when: 'a participant names that ticket or a different one',
      then: 'only a customer confirming the bound ticket produces a receipt',
      domains: { role: roles, ticket: ['A', 'B'] },
      model: ({ role, ticket }) => (role === 'customer' && ticket === 'A' ? 'confirmation' : null),
    },
    {
      id: 'late-notice',
      given: 'a confirmed answer and a possible reopening notice',
      when: 'the workflow checks the guarantee on days six, seven and eight',
      then: 'new evidence affects the next decision according to the day the issue actually recurred',
      domains: { reopen },
      model: ({ reopen }) =>
        ({
          3: [true, true, true],
          7: [false, true, true],
          late: [false, false, true],
        }[reopen] ?? [false, false, false]),
    },
    {
      id: 'acceptance',
      given: 'a proposed answer and a participant requesting acceptance',
      when: 'the service combines delivery state and confirmation authority',
      then: 'a confirmation cannot precede delivery or come from the answering team',
      domains: { role: roles, from: ['QUALITY_REVIEW', 'DELIVERED', 'ACCEPTED'] },
      model: ({ role, from }) => role === 'customer' && from === 'DELIVERED',
    },
    {
      id: 'durable-credit',
      given: 'a ticket handled by an agent with or without human help',
      when: 'confirmations and reopening notices are replayed through days six, seven and eight',
      then: 'only an unassisted confirmed answer earns credit after seven days without a qualifying reopening',
      domains: { deliveries, assisted: [false, true], reopen },
      model({ deliveries, assisted, reopen }) {
        if (!deliveries || assisted || reopen === 3) return ['excluded', 'excluded', 'excluded']
        if (reopen === 7) return ['pending', 'excluded', 'excluded']
        if (reopen === 'late') return ['pending', 'earned', 'excluded']
        return ['pending', 'earned', 'earned']
      },
    },
    {
      id: 'customer-fee',
      given: 'the customer accepted ' + fee + ' cents for support before the current quote changed',
      when: 'a confirmation can repeat and the issue can recur',
      then: 'the ledger charges the accepted cents exactly once on confirmation regardless of agent credit',
      domains: { deliveries, assisted: [false, true], reopen, newQuote: [0, 349] },
      model: ({ deliveries }) => (deliveries ? [fee] : []),
    },
  ]
}
