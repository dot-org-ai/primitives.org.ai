/** The classes and bindings with the types of Cloudflare itself. `pnpm typecheck` checks this file */
import type {
  DurableObjectNamespace,
  Service,
  Vectorize,
  VectorizeIndex,
} from '@cloudflare/workers-types'
import { expectTypeOf, it } from 'vitest'
import type { VectorizeIndexLike } from '../src/do-sqlite-adapter.js'
import { createWorkerProvider } from '../src/worker/db-provider.js'
import type { DatabaseDO, DatabaseService } from '../src/worker.js'

type Binding = Service<DatabaseService>

it('Service<DatabaseService> has open(), and its records can be read', () => {
  expectTypeOf<Binding>().toHaveProperty('open')
  expectTypeOf<Service<typeof DatabaseService>>().toHaveProperty('open')
  const use = async (binding: Binding) => {
    const service = await binding.open('app')
    const created = await service.create('Post', { title: 'a' }, 'p')
    expectTypeOf(created.$id).toEqualTypeOf<string>()
    expectTypeOf((await service.get('Post', 'p'))!.$type).toEqualTypeOf<string>()
    expectTypeOf((await service.list('Post'))[0]!.$id).toEqualTypeOf<string>()
    const [found] = await service.semanticSearch('Post', 'a')
    expectTypeOf(found!.$score).toEqualTypeOf<number>()
    // The other results have a field of the type unknown too
    expectTypeOf((await service.listEvents())[0]!.event).toEqualTypeOf<string>()
    expectTypeOf((await service.emit('a.b', {}))!.id).toEqualTypeOf<string>()
    expectTypeOf((await service.getAction('a'))!.id).toEqualTypeOf<string>()
    expectTypeOf((await service.listActions())[0]!.id).toEqualTypeOf<string>()
    expectTypeOf((await service.getArtifact('Post/p', 'html'))!.url).toEqualTypeOf<string>()
    // As the README does, with a promise too
    createWorkerProvider(service)
    createWorkerProvider(binding.open())
  }
  void use
})

it('DurableObjectNamespace takes DatabaseDO', () => {
  expectTypeOf<DurableObjectNamespace<DatabaseDO>>().toHaveProperty('idFromName')
})

it('an index of Vectorize is a VectorizeIndexLike', () => {
  const take = (index: VectorizeIndex): VectorizeIndexLike => index
  const current = (index: Vectorize): VectorizeIndexLike => index
  void [take, current]
})
