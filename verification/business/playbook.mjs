// Local implementations of the support playbook. No provider calls.
import { assemble } from '../../packages/ai-primitives/src/assembly.ts'
import { canApproveRequest, canHandleTask } from '../../packages/business-as-code/src/roles.ts'
import { createTaskQueue } from '../../packages/digital-tasks/src/queue.ts'
import { canTransition } from '../../packages/services-as-software/src/v3/invoke/invocation-state.ts'

const grants = {
  customer: { canApprove: ['confirm'] },
  agent: { canHandle: ['answer'] },
  reviewer: { canHandle: ['answer', 'review'] },
}
const inWindow = (day) => day <= 7
async function confirm({ role, ticket }) {
  const op = { id: 'Ticket.confirm', version: '1' }
  const api = assemble(
    [op],
    [
      {
        ...op,
        async execute() {
          return 'confirmation'
        },
      },
    ],
    () => ticket === 'A' && canApproveRequest(grants[role], 'confirm')
  )
  try {
    return await api.invoke(op.id, { ticket })
  } catch (error) {
    if (error.message !== 'operation_unavailable') throw error
    return null
  }
}

// The internal desk consumes an event log incrementally. The partner returns a
// serialized statement at each observation time. Both are local simulations.
function replay(variant, fee, { deliveries = 1, assisted, reopen, newQuote = fee }) {
  const events = [
    { id: 'accepted', at: 0, cents: fee },
    { id: 'quote', at: 0, cents: newQuote },
  ]
  for (let i = 0; i < deliveries; i++) events.push({ id: 'confirmation', at: i, assisted })
  if (reopen)
    events.push({
      id: 'reopened',
      at: reopen === 'late' ? 8 : reopen,
      day: reopen === 'late' ? 3 : reopen,
    })
  const log = new Map()
  const ledger = []
  let cursor = 0
  return [6, 7, 8].map((now) => {
    if (variant === 'partner') {
      const statement = JSON.parse(JSON.stringify(events.filter((e) => e.at <= now)))
      const find = (id) => statement.find((row) => row.id === id)
      const receipt = find('confirmation')
      const issue = find('reopened')
      const disputed = Boolean(issue && issue.day < 8)
      return {
        confirmations: receipt ? [receipt.id] : [],
        charges: receipt ? [find('accepted').cents] : [],
        disputed,
        credit:
          !receipt || receipt.assisted || disputed ? 'excluded' : now < 7 ? 'pending' : 'earned',
      }
    }
    while (events[cursor]?.at <= now) {
      const event = events[cursor++]
      if (log.has(event.id)) continue
      log.set(event.id, event)
      if (event.id === 'confirmation') ledger.push(log.get('accepted').cents)
    }
    const disputed = log.has('reopened') && inWindow(log.get('reopened').day)
    const receipt = log.get('confirmation')
    let credit = now >= (variant === 'early' ? 6 : 7) ? 'earned' : 'pending'
    if (!receipt || receipt.assisted || disputed) credit = 'excluded'
    return {
      confirmations: [...log.keys()].filter((id) => id === 'confirmation'),
      charges: [...ledger],
      disputed,
      credit,
    }
  })
}

export function playbook(variant, fee) {
  if (!['internal', 'partner', 'early'].includes(variant)) throw Error('Unknown support playbook')
  const history = (input) => replay(variant, fee, input)
  return {
    'confirmation-log': (input) => history(input).at(-1).confirmations,
    'customer-authority': ({ role }) => ({
      answer: canHandleTask(grants[role], 'answer'),
      confirm: canApproveRequest(grants[role], 'confirm'),
    }),
    'specialist-review': async ({ worker, escalated }) => {
      const queue = createTaskQueue()
      await queue.add({
        id: 'ticket',
        status: 'queued',
        priority: 'normal',
        createdAt: new Date(0),
        verb: escalated ? 'review' : 'answer',
        allowedWorkers: escalated ? ['human'] : ['any'],
      })
      return (await queue.getNextForWorker({ type: worker, id: 'member' }))?.id ?? null
    },
    'reopen-window': ({ day }) => inWindow(day),
    'review-first': ({ from, to }) => canTransition(from, to),
    'confirm-answer': confirm,
    'late-notice': (input) => history(input).map((point) => point.disputed),
    acceptance: async ({ from, role }) =>
      canTransition(from, 'ACCEPTED') && Boolean(await confirm({ role, ticket: 'A' })),
    'durable-credit': (input) => history(input).map((point) => point.credit),
    'customer-fee': (input) => history(input).at(-1).charges,
  }
}
