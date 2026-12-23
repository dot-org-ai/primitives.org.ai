/** The types of the data that a handler gets. `pnpm typecheck` checks this file */
import { expectTypeOf, it } from 'vitest'
import { on } from '../src/on.js'
import type { WorkflowContext } from '../src/types.js'

interface Order {
  id: string
  total: number
}

it('a handler can say which data it expects', () => {
  const use = ($: WorkflowContext) => {
    $.on.Order.placed(async (order: Order, $) => {
      expectTypeOf(order).toEqualTypeOf<Order>()
      expectTypeOf($).toEqualTypeOf<WorkflowContext>()
      await $.send('Payment.charge', { amount: order.total })
    })
    $.on.Order.placed(({ id }: Order) => ({ id }))
    $.on.Shipment.sent((shipment: { code: string }) => shipment.code)
    on.Order.placed((order: Order) => void order.id)

    // A handler that is there already
    const ship = (order: Order) => order.id
    $.on.Order.paid(ship)
  }
  void use
})

it('data without a type stays unknown, because nothing checks it', () => {
  const use = ($: WorkflowContext) => {
    $.on.Order.placed((order) => {
      expectTypeOf(order).toEqualTypeOf<unknown>()
      // @ts-expect-error the data is not checked
      void order.id
    })
    // @ts-expect-error the second parameter is the context
    $.on.Order.placed((_order: Order, _$: string) => {})
    // @ts-expect-error a handler is a function
    $.on.Order.placed({ id: '1' })
  }
  void use
})
