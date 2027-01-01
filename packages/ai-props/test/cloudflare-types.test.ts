/** The service with the types of Cloudflare itself. `pnpm typecheck` checks this file */
import type { Service } from '@cloudflare/workers-types'
import { expectTypeOf, it } from 'vitest'
import type { PropsService, PropsServiceCore } from '../src/worker.js'

type Stub = Awaited<ReturnType<Service<PropsService>['open']>>

/** The methods that give nothing over a binding, because Cloudflare refuses the type of the result */
type Refused = {
  [Name in keyof PropsServiceCore & keyof Stub]: Stub[Name] extends (...args: never[]) => infer R
    ? [Awaited<R>] extends [never]
      ? Name
      : never
    : Name
}[keyof PropsServiceCore & keyof Stub]

it('each method of Service<PropsService> has a result', () => {
  expectTypeOf<Refused>().toEqualTypeOf<never>()
  const use = async (binding: Service<PropsService>) => {
    const service = await binding.open()
    const { props, cached } = await service.generate({ schema: { title: 'A title' } })
    expectTypeOf(cached).toEqualTypeOf<boolean>()
    expectTypeOf(props['title']).not.toBeNever()
    expectTypeOf((await service.validate({}, {})).errors[0]!.path).toEqualTypeOf<string>()
  }
  void use
})

it('the class itself keeps the types that the caller gives', () => {
  const use = async (service: PropsServiceCore) => {
    const { props } = await service.generate<{ title: string }>({ schema: {} })
    expectTypeOf(props).toEqualTypeOf<{ title: string }>()
    expectTypeOf(service.getSync<{ title: string }>({}).title).toEqualTypeOf<string>()
    expectTypeOf(service.sanitize({ title: 'a' }, {}).title).toEqualTypeOf<string | undefined>()
    expectTypeOf((await service.generate({ schema: {} })).props).toEqualTypeOf<
      Record<string, unknown>
    >()
  }
  void use
})
