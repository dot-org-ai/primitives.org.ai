/** The service with the types of Cloudflare itself. `pnpm typecheck` checks this file */
import type { Service } from '@cloudflare/workers-types'
import { expectTypeOf, it } from 'vitest'
import type { WorkflowService, WorkflowServiceSession } from '../src/worker.js'

type Stub = Awaited<ReturnType<Service<WorkflowService>['open']>>

/** The methods that give nothing over a binding, because Cloudflare refuses the type of the result */
type Refused = {
  [Name in keyof WorkflowServiceSession & keyof Stub]: Stub[Name] extends (
    ...args: never[]
  ) => infer R
    ? [Awaited<R>] extends [never]
      ? Name
      : never
    : Name
}[keyof WorkflowServiceSession & keyof Stub]

it('each method of Service<WorkflowService> has a result', () => {
  expectTypeOf<Refused>().toEqualTypeOf<never>()
  const use = async (binding: Service<WorkflowService>) => {
    const service = await binding.open()
    const { id } = await service.create('orders')
    expectTypeOf(id).toEqualTypeOf<string>()
    expectTypeOf((await service.getEventHistory(id))[0]!.timestamp).toEqualTypeOf<Date>()
    expectTypeOf((await service.getState(id)).history[0]!.name).toEqualTypeOf<string>()
    // A copy goes back in
    await service.import(await service.export(id))
  }
  void use
})
