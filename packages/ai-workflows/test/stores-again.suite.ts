/** What storing an artifact under a key that exists must do, on every digital-objects provider. */
import { expect, it } from 'vitest'
import type { DigitalObjectsProvider } from 'digital-objects'
import type { DigitalObjectsAdapterOptions } from '../src/digital-objects-adapter.js'
import type { DatabaseContext } from '../src/types.js'

export function storesAgain(
  open: () => DigitalObjectsProvider,
  create: (
    provider: DigitalObjectsProvider,
    options?: DigitalObjectsAdapterOptions
  ) => Promise<DatabaseContext<string>>
) {
  it('replaces all of the artifact', async () => {
    const provider = open()
    const first = await create(provider, { workflowId: 'orders' })
    await first.storeArtifact({
      key: 'module',
      type: 'ast',
      sourceHash: 'old',
      content: { version: 1 },
      metadata: { language: 'ts' },
    })
    const second = { key: 'module', type: 'esm' as const, sourceHash: 'new', content: 'code' }
    const other = await create(provider)
    await other.storeArtifact(second)

    expect(await first.getArtifact('module')).toBe('code')
    // Neither the metadata nor the workflow of the old artifact is left
    expect((await provider.get('module'))?.data).toEqual(second)
    expect(await provider.list('Artifact')).toHaveLength(1)
  })

  it('lets several callers store a new key at once', async () => {
    const adapter = await create(open())
    await Promise.all(
      [1, 2, 3].map((content) =>
        adapter.storeArtifact({ key: 'module', type: 'ast', sourceHash: 'a', content })
      )
    )
    expect([1, 2, 3]).toContain(await adapter.getArtifact('module'))
  })
}
