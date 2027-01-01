/**
 * Compile-time checks for `$`. Run by `pnpm typecheck` through tsconfig.types.json.
 */

import { createWorkflowRuntime, type WorkflowContext } from 'ai-workflows'
import { workers, type NotifyResult } from 'digital-workers'
import { $, createDollar, type DollarExtension, type UntypedRemote } from '../src/dollar.js'
import type { BusinessOperations } from '../src/types.js'

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
  ? true
  : false
const check = <T extends true>(..._proof: T[]) => {}

const { $: workflow } = createWorkflowRuntime()
const greeter = { name: 'greeter', members: () => ({ greet: (name: string) => name.length }) }

// The default $ is still the finance helper.
const finance: BusinessOperations = $
check<Equal<ReturnType<typeof $.format>, string>>()
// @ts-expect-error no workflow is bound
void $.on
// @ts-expect-error typos stay errors
$.fromat(1)

// Extensions are typed, and only on the result.
const _greeting = $.extend(greeter)
check<Equal<ReturnType<typeof _greeting.greet>, number>>()
// @ts-expect-error the original is unchanged
$.greet('Ada')

// A bound $ is a WorkflowContext and a finance helper.
const bound = createDollar({ workflow })
const asWorkflow: WorkflowContext = bound
const asFinance: BusinessOperations = bound
const extendedWorkflow: WorkflowContext = bound.extend(greeter).extend(workers)
// @ts-expect-error no typed paths were declared
bound.Order.ship({})

// An extension can require members. Unbound $ does not have them.
bound.extend(workers)
// @ts-expect-error workers needs a workflow
$.extend(workers)
const needsGreet: DollarExtension<
  { twice(name: string): number },
  { greet(name: string): number }
> = { name: 'twice', members: ($) => ({ twice: (name) => $.greet(name) * 2 }) }
bound.extend(greeter).extend(needsGreet).twice('Ada')
// @ts-expect-error greeter was not added
bound.extend(needsGreet)

// Handlers receive the extended $ and a typed payload.
const full = bound.extend(greeter).extend(workers)
full.on.Order.placed<{ total: number }>(async (order, $) => {
  check<Equal<typeof order, { total: number }>>()
  $.margin(order.total, $.greet('Ada'))
  const _notified = await $.notify('finance', 'placed')
  check<Equal<typeof _notified, NotifyResult>>()
  // @ts-expect-error not a member
  $.missing()
})
full.on.Order.placed((order: { total: number }, $) => $.greet(String(order.total)))
full.every.hour(($) => {
  $.greet('Ada')
  $.margin(1, 1)
})
// Handlers written against WorkflowContext still register.
full.on.Order.placed((_order: unknown, $: WorkflowContext) => $.send('Order.seen', {}))

// The remote's own type is inferred. An untyped remote must be asked for.
const remote = createDollar({ remote: { users: { get: async (id: string) => ({ id }) } } })
remote.users.get('u1').then(({ id }) => id.length)
// @ts-expect-error wrong input type
remote.users.get(1)
// @ts-expect-error a remote alone cannot register handlers
void remote.on
const untyped = createDollar<UntypedRemote>({ remote: {} as UntypedRemote })
untyped.any.path.at.all({ works: true })
check<Equal<ReturnType<typeof untyped.format>, string>>()

// The README example.
const pricing = {
  name: 'pricing',
  members: ($) => ({
    markup: (cost: number, percent: number) => $.format(cost * (1 + percent / 100)),
  }),
} satisfies DollarExtension<object, typeof $>
const _marked = $.extend(pricing).markup(100, 25)
check<Equal<typeof _marked, string>>()

export { finance, asWorkflow, asFinance, extendedWorkflow }
