import applicability from './applicability.spec.mjs'
import definition from './definition.spec.mjs'
import books from './books.spec.mjs'
import agents from './agents.spec.mjs'
import { resolveOutcomeAmount } from './src/finance/outcome-contract.ts'
import { getApprovalChainForRequest } from './src/organization.ts'
import { defineOperations, evaluateOperations } from './src/operations.ts'
import {
  canApproveRequest,
  canDelegateTask,
  canHandleTask,
  findRoleForTask,
  hasPermission,
} from './src/roles.ts'

// A staffed seat may perform work without holding the founder's approvals.
const seats = {
  operator: { canHandle: ['publish', 'spend'], permissions: { listing: ['act:publish'] } },
  editor: { canHandle: ['publish'], canDelegate: ['publish'], permissions: { listing: ['act:*'] } },
  owner: { canApprove: ['publish', 'spend'], canDelegate: ['*'], permissions: { '*': ['read'] } },
  vacant: {},
}

export default [
  ...applicability,
  ...definition,
  ...books,
  ...agents,
  {
    id: 'operating-dependencies',
    given: 'two offers depend on different capabilities and one shared process',
    when: 'process evidence, one capability check and the other offer check vary independently',
    then: 'a failure blocks dependent offers, missing evidence stays inconclusive and siblings remain independent',
    domains: {
      process: ['pass', 'fail', 'missing'],
      check: ['pass', 'fail', 'inconclusive'],
      fee: ['pass', 'fail', 'missing'],
    },
    model({ process, check, fee }) {
      const state = (a, b) => {
        if (a === 'fail' || b === 'fail') return 'fail'
        if (a === 'pass' && b === 'pass') return 'pass'
        return 'inconclusive'
      }
      const a = state(process, check)
      const b = state(process, fee)
      return [a, b, state(a, b)]
    },
    observe({ process, check, fee }) {
      const model = defineOperations({
        id: 'desk',
        version: '1',
        parts: {
          a: { kind: 'offer', checks: ['priceA'], requires: ['answer'] },
          b: { kind: 'offer', checks: ['priceB'], requires: ['review'] },
          answer: { kind: 'capability', checks: ['answer'], requires: ['intake'] },
          review: { kind: 'capability', checks: ['review'], requires: ['intake'] },
          intake: { kind: 'process', checks: ['intake'] },
        },
      })
      const results = {
        priceA: 'pass',
        priceB: fee,
        answer: check,
        review: 'pass',
        intake: process,
      }
      const report = evaluateOperations(
        model,
        Object.entries(results)
          .filter(([, status]) => status !== 'missing')
          .map(([id, status]) => ({ id, status }))
      )
      return [report.parts.a.status, report.parts.b.status, report.status]
    },
  },
  {
    id: 'approval-limits',
    given:
      'an expense policy names the complete approver list at each limit and may have an unlimited final level',
    when: 'the business routes a request around each threshold in different declaration orders',
    then: 'the smallest covering limit applies and an unknown or excessive amount stays with the highest authority',
    domains: {
      amount: [null, 0, 1, 99, 100, 101, 499, 500, 501],
      order: ['ascending', 'descending', 'interleaved'],
      unlimited: [true, false],
      active: [true, false],
    },
    model({ amount, unlimited, active }) {
      if (!active) return []
      if (amount === 0) return ['operator']
      if ([1, 99, 100].includes(amount)) return ['lead']
      if (unlimited && (amount === 501 || amount === null)) return ['finance', 'owner']
      return ['lead', 'finance']
    },
    async observe({ amount, order, unlimited, active }) {
      const level = (threshold, ...roles) => ({
        threshold,
        approvers: roles.map((roleId) => ({ type: 'role', roleId })),
      })
      const levels = [level(0, 'operator'), level(100, 'lead'), level(500, 'lead', 'finance')]
      if (unlimited) levels.push(level(Infinity, 'finance', 'owner'))
      if (order === 'descending') levels.reverse()
      if (order === 'interleaved') levels.unshift(levels.splice(1, 1)[0])
      const org = {
        approvalChains: [
          { type: 'expense', active: false, levels: [level(Infinity, 'former-owner')] },
          { type: 'refund', levels: [level(Infinity, 'support')] },
          { type: 'expense', active, levels },
        ],
      }
      return getApprovalChainForRequest(org, 'expense', amount ?? undefined).map(
        (approver) => approver.roleId
      )
    },
  },
  {
    id: 'founder-approvals',
    given: 'a founder retains approvals while an operator and editor staff the startup',
    when: 'a role asks to handle, delegate, approve or act on a listing or an invoice',
    then: 'each grant stands alone and a listing grant never extends to an invoice',
    domains: {
      seat: Object.keys(seats),
      request: ['publish', 'spend', 'sign'],
      resource: ['listing', 'invoice'],
    },
    model({ seat, request, resource }) {
      const known = request !== 'sign'
      const edit = seat === 'editor' && request === 'publish'
      return {
        handle: edit || (seat === 'operator' && known),
        delegate: edit || seat === 'owner',
        approve: seat === 'owner' && known,
        read: seat === 'owner',
        act:
          resource === 'listing' &&
          (seat === 'editor' || (seat === 'operator' && request === 'publish')),
      }
    },
    async observe({ seat, request, resource }) {
      const role = seats[seat]
      return {
        handle: canHandleTask(role, request),
        delegate: canDelegateTask(role, request),
        approve: canApproveRequest(role, request),
        read: hasPermission(role, resource, 'read'),
        act: hasPermission(role, resource, 'act:' + request),
      }
    },
  },
  {
    id: 'spend-escalation',
    given: 'finance handles spending through 2500 minor units and the owner handles larger amounts',
    when: 'the dispatcher routes a spend, publication or unconfigured task',
    then: 'only spending above the limit escalates and unrelated rules cannot supply a fallback',
    domains: { task: ['spend', 'publish', 'sign'], amount: [0, 2499, 2500, 2501] },
    model: ({ task, amount }) =>
      ({
        spend: amount > 2500 ? 'owner' : 'finance',
        publish: 'editor',
        sign: null,
      }[task]),
    async observe({ task, amount }) {
      const rules = [
        { taskType: 'spend', requiredRole: 'finance', escalateAbove: 2500, escalateTo: 'owner' },
        { taskType: 'publish', requiredRole: 'editor' },
        { taskType: 'spend', requiredRole: 'owner' },
      ]
      return findRoleForTask(task, rules, { amount })?.requiredRole ?? null
    },
  },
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
