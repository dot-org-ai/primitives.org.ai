import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchModels, type CatalogEntry, type Model } from '../scripts/fetch-models.js'

const model = (id: string, prompt = '1', more: Partial<Model> = {}): Model => ({
  id,
  created: 1,
  pricing: { prompt, completion: '1' },
  ...more,
})

const entry = (
  slug: string,
  native: string | null,
  variant = 'standard',
  host = { slug: 'openai', baseUrl: 'https://api.openai.com/v1' }
): CatalogEntry => ({
  slug,
  endpoint: {
    variant,
    provider_model_id: native,
    provider_slug: `${host.slug}/zdr`,
    provider_info: host,
  },
})

let folder: string
let output: string
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'models-'))
  output = join(folder, 'models.mjs')
  writeFileSync(output, 'before')
  vi.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => {
  rmSync(folder, { recursive: true })
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** Runs the script with these answers of OpenRouter, and returns the models it wrote */
async function run(
  models: Model[],
  catalog: CatalogEntry[] | Response,
  current: Model[] = [],
  allowLost = false
): Promise<Record<string, Model>> {
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === 'https://openrouter.ai/api/v1/models') return Response.json({ data: models })
    return catalog instanceof Response ? catalog : Response.json({ data: catalog })
  })
  await fetchModels({ output, current, allowLost })
  const { default: written } = (await import(`${pathToFileURL(output).href}?${Math.random()}`)) as {
    default: Model[]
  }
  return Object.fromEntries(written.map((item) => [item.id, item]))
}

describe('fetchModels', () => {
  it('writes the native ID and the plain name of the provider', async () => {
    const written = await run([model('openai/gpt-4o')], [entry('openai/gpt-4o', 'gpt-4o')])
    expect(written['openai/gpt-4o']).toMatchObject({
      provider: 'openai',
      provider_model_id: 'gpt-4o',
      endpoint: { baseUrl: 'https://api.openai.com/v1', modelId: 'gpt-4o' },
    })
  })

  it('writes a native ID without space around it', async () => {
    const written = await run([model('openai/x')], [entry('openai/x', 'x-1\t')])
    expect(written['openai/x']).toMatchObject({
      provider_model_id: 'x-1',
      endpoint: { modelId: 'x-1' },
    })
  })

  it.each(['before', 'after'])('takes no variant that comes %s the standard model', async (at) => {
    const entries = [
      entry('openai/gpt-4o', 'gpt-4o'),
      entry('openai/gpt-4o', 'gpt-4o-64k-output-alpha', 'extended'),
    ]
    if (at === 'before') entries.reverse()
    const written = await run([model('openai/gpt-4o'), model('openai/gpt-4o:extended')], entries)
    expect(written['openai/gpt-4o']!.provider_model_id).toBe('gpt-4o')
    expect(written['openai/gpt-4o:extended']).not.toHaveProperty('provider_model_id')
  })

  it('takes no native ID if there are only variants', async () => {
    const written = await run(
      [model('openai/a'), model('openai/b')],
      [entry('openai/a', 'a'), entry('openai/b', 'b-free', 'free')]
    )
    expect(written['openai/b']).toMatchObject({ provider: 'openai' })
    expect(written['openai/b']).not.toHaveProperty('provider_model_id')
  })

  it('keeps a native ID that models with different prices share only where it belongs', async () => {
    const written = await run(
      [
        model('openai/gpt-5.4', '1'),
        model('openai/gpt-5.4-image', '2'),
        model('openai/same', '3'),
        model('openai/same-price', '3'),
        model('openai/same-search', '3', {
          pricing: { prompt: '3', completion: '1', web_search: '9' },
        }),
        model('anthropic/claude-4.5', '4'),
        model('anthropic/claude-4.5-fast', '5'),
        model('openai/x', '4'),
        model('openai/y', '5'),
      ],
      [
        entry('openai/gpt-5.4', 'gpt-5.4-2026-03-05'),
        entry('openai/gpt-5.4-image', 'gpt-5.4-2026-03-05'),
        entry('openai/same', 'same'),
        entry('openai/same-price', 'same'),
        entry('openai/same-search', 'same'),
        entry('anthropic/claude-4.5', 'claude-4-5-20251001'),
        entry('anthropic/claude-4.5-fast', 'claude-4-5-20251001'),
        entry('openai/x', 'z'),
        entry('openai/y', 'z'),
      ]
    )
    const natives = Object.values(written).map((item) => [item.id, item.provider_model_id])
    expect(Object.fromEntries(natives)).toEqual({
      'openai/gpt-5.4': 'gpt-5.4-2026-03-05',
      'openai/gpt-5.4-image': undefined,
      'openai/same': 'same',
      'openai/same-price': undefined,
      'openai/same-search': undefined,
      'anthropic/claude-4.5': 'claude-4-5-20251001',
      'anthropic/claude-4.5-fast': undefined,
      'openai/x': undefined,
      'openai/y': undefined,
    })
    expect(written['openai/x']).not.toHaveProperty('endpoint')
  })

  it('keeps a native ID that models with one price share only for the model and its shorter name', async () => {
    const written = await run(
      [
        model('openai/o3-mini'),
        model('openai/o3-mini-high'),
        model('openai/gpt-4o'),
        model('openai/gpt-4'),
        model('anthropic/claude-haiku-4.5'),
        model('anthropic/claude-haiku-4.5-fast'),
        model('anthropic/claude-haiku'),
        model('cohere/command-r'),
        model('cohere/command-r-08-2024'),
        model('mistralai/mistral-large'),
        model('mistralai/mistral-large-2407'),
      ],
      [
        entry('openai/o3-mini', 'o3-mini-2025-01-31'),
        entry('openai/o3-mini-high', 'o3-mini-2025-01-31'),
        entry('openai/gpt-4o', 'gpt-4o-2024-11-20'),
        entry('openai/gpt-4', 'gpt-4o-2024-11-20'),
        entry('anthropic/claude-haiku-4.5', 'claude-haiku-4-5-20251001'),
        entry('anthropic/claude-haiku-4.5-fast', 'claude-haiku-4-5-20251001'),
        entry('anthropic/claude-haiku', 'claude-haiku-4-5-20251001'),
        entry('cohere/command-r', 'command-r-08-2024'),
        entry('cohere/command-r-08-2024', 'command-r-08-2024'),
        entry('mistralai/mistral-large', 'mistral-large-2407'),
        entry('mistralai/mistral-large-2407', 'mistral-large-2407'),
      ]
    )
    const natives = Object.values(written).map((item) => [item.id, item.provider_model_id])
    expect(Object.fromEntries(natives)).toEqual({
      'openai/o3-mini': 'o3-mini-2025-01-31',
      'openai/o3-mini-high': undefined,
      'openai/gpt-4o': 'gpt-4o-2024-11-20',
      'openai/gpt-4': undefined,
      'anthropic/claude-haiku-4.5': 'claude-haiku-4-5-20251001',
      'anthropic/claude-haiku-4.5-fast': undefined,
      'anthropic/claude-haiku': undefined,
      'cohere/command-r': 'command-r-08-2024',
      'cohere/command-r-08-2024': 'command-r-08-2024',
      'mistralai/mistral-large': 'mistral-large-2407',
      'mistralai/mistral-large-2407': 'mistral-large-2407',
    })
  })

  it.each([
    ['is gone', () => new Response('{"error":{}}', { status: 404 }), '404'],
    ['has another form', () => Response.json({ models: [] }), 'no list'],
    ['has no standard models', () => [entry('openai/gpt-4o', 'x', 'free')], 'no native IDs'],
  ])('stops and writes nothing if the catalog %s', async (_, catalog, message) => {
    await expect(run([model('openai/gpt-4o')], catalog())).rejects.toThrow(message)
    expect(readFileSync(output, 'utf8')).toBe('before')
  })

  it('stops if many known models are missing, unless that is allowed', async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `openai/m${i}`)
    const current = ids.map((id) => model(id))
    const catalog = [entry('openai/m0', 'm0')]
    const first = (count: number) => ids.slice(0, count).map((id) => model(id))

    await expect(run(first(7), catalog, current)).rejects.toThrow(
      /3 of the 10 known models are missing: openai\/m7, openai\/m8, openai\/m9.*--allow-lost/
    )
    expect(readFileSync(output, 'utf8')).toBe('before')
    const delisted = (written: Record<string, Model>) =>
      Object.values(written).filter((item) => item.delisted).length
    const written = await run(first(7), catalog, current, true)
    expect(delisted(written)).toBe(3)
    // Models retire, so a few may go
    expect(delisted(await run(first(8), catalog, current))).toBe(2)
    // Those that went before do not count again
    expect(delisted(await run(first(6), catalog, Object.values(written)))).toBe(4)
  })

  it('keeps a model that left the list, with its price, until it returns', async () => {
    const catalog = [entry('openai/new', 'new')]
    const gone = model('openai/gone', '7', { provider: 'openai', provider_model_id: 'gone' })
    const current = [gone, ...['a', 'b', 'c', 'd'].map((id) => model(`openai/${id}`))]
    const listed = ['new', 'a', 'b', 'c', 'd'].map((id) => model(`openai/${id}`))

    const first = await run(listed, catalog, current)
    expect(first['openai/gone']).toEqual({ ...gone, delisted: true })
    expect(first['openai/a']).not.toHaveProperty('delisted')

    const back = model('openai/gone', '8')
    const second = await run(
      [...listed, back],
      [...catalog, entry('openai/gone', 'gone')],
      Object.values(first)
    )
    expect(second['openai/gone']).toMatchObject({ pricing: { prompt: '8' } })
    expect(second['openai/gone']).not.toHaveProperty('delisted')
    expect(second['openai/gone']).not.toHaveProperty('added')
  })

  it('writes when the list first had a model, but not for the models it has now', async () => {
    const catalog = [entry('openai/new', 'new')]
    const listed = [model('openai/new'), model('openai/old')]
    const first = await run(listed, catalog, [model('openai/old')])
    expect(first['openai/new']!.added).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(first['openai/old']).not.toHaveProperty('added')

    const earlier = [model('openai/old'), model('openai/new', '1', { added: '2026-01-02' })]
    expect((await run(listed, catalog, earlier))['openai/new']!.added).toBe('2026-01-02')
  })

  it('does not move a known model between its provider and the gateway', async () => {
    const azure = { slug: 'azure', baseUrl: 'https://azure.example' }
    const direct = (id: string) => ({
      provider: 'openai',
      provider_model_id: `${id}-2025`,
      endpoint: { baseUrl: 'https://api.openai.com/v1', modelId: `${id}-2025` },
    })
    const written = await run(
      ['direct', 'gateway', 'same', 'new'].map((id) => model(`openai/${id}`, '2')),
      [
        entry('openai/direct', 'direct', 'standard', azure),
        entry('openai/gateway', 'gateway'),
        entry('openai/same', 'same-2026'),
        entry('openai/new', 'new'),
      ],
      [
        model('openai/direct', '1', direct('direct')),
        model('openai/gateway', '1', { provider: 'azure' }),
        model('openai/same', '1', direct('same')),
      ]
    )
    expect(written['openai/direct']).toMatchObject({
      ...direct('direct'),
      pricing: { prompt: '2' },
    })
    expect(written['openai/gateway']).toMatchObject({ provider: 'azure' })
    expect(written['openai/gateway']).not.toHaveProperty('provider_model_id')
    expect(written['openai/same']!.provider_model_id).toBe('same-2026')
    expect(written['openai/new']).toMatchObject({ provider: 'openai', provider_model_id: 'new' })
  })

  it('keeps the name and age of a known model, by which partial names find it', async () => {
    const changed = model('openai/a', '2', { name: 'New', created: 9 })
    const known = model('openai/a', '1', { name: 'Old', created: 1 })
    const written = await run([changed], [entry('openai/a', 'a')], [known])
    expect(written['openai/a']).toMatchObject({ name: 'Old', created: 1, pricing: { prompt: '2' } })
  })

  it('writes no benchmarks or other large fields that nothing here reads', async () => {
    const large = { benchmarks: { elo: 1 }, links: {} } as Partial<Model>
    const written = await run([model('openai/a', '1', large)], [entry('openai/a', 'a')])
    expect(written['openai/a']).not.toHaveProperty('benchmarks')
    expect(written['openai/a']).not.toHaveProperty('links')
  })

  it('stops if a model would lose its native ID, unless that is allowed', async () => {
    const models = [model('openai/a'), model('openai/b')]
    const catalog = [entry('openai/a', 'a'), entry('openai/b', null)]
    const current = ['openai/a', 'openai/b', 'openai/retired'].map((id) =>
      model(id, '1', { provider_model_id: id.slice(7) })
    )
    await expect(run(models, catalog, current)).rejects.toThrow(/lose their native ID: openai\/b\b/)
    expect(readFileSync(output, 'utf8')).toBe('before')
    expect(await run(models, catalog, current, true)).toHaveProperty(['openai/b'])
  })
})
