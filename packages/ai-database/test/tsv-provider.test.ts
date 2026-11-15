/**
 * TsvProvider: each type is one readable TSV file in a directory.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtemp, readFile, writeFile, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DB,
  setProvider,
  createMemoryProvider,
  configureAIGeneration,
  setValueGenerator,
  resetValueGenerator,
} from '../src/index.js'
import type { DBProvider, ValueGenerator } from '../src/index.js'
import {
  createTsvProvider,
  TsvFormatError,
  escapeCell,
  unescapeCell,
  encodeList,
  decodeList,
} from '../src/tsv-provider.js'

vi.mock('ai-functions', () => ({ generateObject: vi.fn() }))

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'aidb-tsv-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
  configureAIGeneration({ enabled: true })
  resetValueGenerator()
})

const read = (name: string) => readFile(join(dir, name), 'utf8')

/** Every file in the directory, name -> bytes. */
async function snapshot(): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const name of (await readdir(dir)).sort()) out[name] = await read(name)
  return out
}

describe('cell codec', () => {
  it('escapes reversibly', () => {
    const value = 'a\tb\nc\\d\re'
    expect(escapeCell(value)).toBe('a\\tb\\nc\\\\d\\re')
    expect(unescapeCell(escapeCell(value))).toBe(value)
    expect(unescapeCell('C:\\dir')).toBe('C:\\dir')
  })

  it('joins lists with ", " and keeps an item comma', () => {
    const items = ['http', 'sdk, cli', 'tab\there']
    expect(encodeList(items)).toBe('http, sdk\\, cli, tab\\there')
    expect(decodeList(encodeList(items))).toEqual(items)
    expect(decodeList('create, get, list')).toEqual(['create', 'get', 'list'])
  })
})

const SCHEMA = {
  Vendor: {
    $key: 'domain',
    name: 'string',
    domain: 'string',
    productCount: 'number',
    public: 'boolean',
    interfaces: 'string[]',
    products: ['What APIs does this vendor offer? ->Product'],
  },
  Product: { $key: ['vendor', 'slug'], name: 'string', slug: 'string', vendor: '<-Vendor' },
}

describe('files', () => {
  it('round trip: write, read in a new provider, equal', async () => {
    const one = createTsvProvider({ dir, schema: SCHEMA })
    const data = {
      name: 'Acme\tCorp\nLtd \\ Co',
      domain: 'acme.com',
      productCount: 3,
      public: false,
      interfaces: ['http', 'sdk, cli'],
      products: ['product_a', 'product_b'],
      note: 'an undeclared field',
    }
    const created = await one.create('Vendor', 'vendor_acme-com', data)
    await one.create('Product', 'product_a', { name: 'A', slug: 'a', vendor: 'vendor_acme-com' })

    const two = createTsvProvider({ dir, schema: SCHEMA })
    expect(await two.get('Vendor', 'vendor_acme-com')).toEqual(created)
    expect((await two.get('Product', 'product_a'))!['vendor']).toBe('vendor_acme-com')

    const text = await read('Vendor.tsv')
    const [header, row] = text.trimEnd().split('\n')
    expect(header).toBe(
      'id\tname\tdomain\tproductCount\tpublic\tinterfaces\tproducts\tcreatedAt\tnote\tupdatedAt'
    )
    expect(row!.split('\t')).toHaveLength(10)
    expect(row).toContain('Acme\\tCorp\\nLtd \\\\ Co')
    expect(row).toContain('http, sdk\\, cli')
    expect(row).toContain('product_a, product_b')
  })

  it('a hand-edited file (extra column, reordered rows) loads, and the extra survives', async () => {
    await writeFile(
      join(dir, 'Vendor.tsv'),
      [
        'id\tname\treviewer\tdomain',
        'vendor_zeta-io\tZeta\tann\tzeta.io',
        'vendor_acme-com\tAcme\t\tacme.com',
        '',
      ].join('\n')
    )
    const tsv = createTsvProvider({ dir, schema: SCHEMA, timestamps: false })
    expect((await tsv.list('Vendor')).map((r) => r['$id'])).toEqual([
      'vendor_acme-com',
      'vendor_zeta-io',
    ])
    expect((await tsv.get('Vendor', 'vendor_zeta-io'))!['reviewer']).toBe('ann')

    await tsv.update('Vendor', 'vendor_acme-com', { productCount: 2 })

    expect(await read('Vendor.tsv')).toBe(
      [
        'id\tname\tdomain\tproductCount\tpublic\tinterfaces\tproducts\treviewer',
        'vendor_acme-com\tAcme\tacme.com\t2\t\t\t\t',
        'vendor_zeta-io\tZeta\tzeta.io\t\t\t\t\tann',
        '',
      ].join('\n')
    )
  })

  it('an untouched file is never rewritten, even in a different order', async () => {
    const original =
      'id\tname\tdomain\nvendor_zeta-io\tZeta\tzeta.io\nvendor_acme-com\tAcme\tacme.com\n'
    await writeFile(join(dir, 'Vendor.tsv'), original)
    const tsv = createTsvProvider({ dir, schema: SCHEMA })
    await tsv.list('Vendor')
    await tsv.update('Vendor', 'vendor_acme-com', { name: 'Acme' })
    expect(await read('Vendor.tsv')).toBe(original)
  })

  it('a malformed row names the file and line', async () => {
    await writeFile(
      join(dir, 'Vendor.tsv'),
      'id\tname\tdomain\nvendor_acme-com\tAcme\tacme.com\nvendor_x\tX\tx.com\tstray\n'
    )
    const tsv = createTsvProvider({ dir, schema: SCHEMA })
    const err = await tsv.list('Vendor').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(TsvFormatError)
    expect((err as Error).message).toBe(
      'Vendor.tsv line 3: 4 cells but the header has 3 columns (an unescaped tab?)'
    )
  })

  it('a duplicate id and an empty id are errors too', async () => {
    await writeFile(join(dir, 'A.tsv'), 'id\tname\na\tx\na\ty\n')
    await expect(createTsvProvider({ dir }).list('A')).rejects.toThrow(
      'A.tsv line 3: id "a" already appears on line 2'
    )
    await writeFile(join(dir, 'B.tsv'), 'id\tname\n\tx\n')
    await expect(createTsvProvider({ dir }).list('B')).rejects.toThrow(
      'B.tsv line 2: the id cell is empty'
    )
  })

  it('concurrent writers in one process are serialised', async () => {
    const tsv = createTsvProvider({ dir, timestamps: false })
    await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        tsv.create('Item', `item-${String(i).padStart(2, '0')}`, { n: i })
      )
    )
    const lines = (await read('Item.tsv')).trimEnd().split('\n')
    expect(lines).toHaveLength(26)
    expect((await readdir(dir)).filter((f) => f.includes('.tmp-'))).toEqual([])
  })

  it('relationships: edges go to _edges.tsv and related() reads them back', async () => {
    const tsv = createTsvProvider({ dir, schema: SCHEMA })
    await tsv.create('Vendor', 'vendor_acme-com', { name: 'Acme', domain: 'acme.com' })
    await tsv.create('Product', 'product_a', { name: 'A', slug: 'a' })
    await tsv.relate('Vendor', 'vendor_acme-com', 'products', 'Product', 'product_a', {
      matchMode: 'fuzzy',
      similarity: 0.91,
    })
    const again = createTsvProvider({ dir, schema: SCHEMA })
    expect(
      (await again.related('Vendor', 'vendor_acme-com', 'products')).map((r) => r['$id'])
    ).toEqual(['product_a'])
    expect(await read('_edges.tsv')).toBe(
      'fromType\tfromId\trelation\ttoType\ttoId\tmatchMode\tsimilarity\tmatchedType\n' +
        'Vendor\tvendor_acme-com\tproducts\tProduct\tproduct_a\tfuzzy\t0.91\t\n'
    )
  })
})

describe('provenance', () => {
  it('lives in <type>.prov.tsv, keyed by record and field; the main file is untouched', async () => {
    const tsv = createTsvProvider({ dir, schema: SCHEMA, timestamps: false })
    await tsv.create('Vendor', 'vendor_acme-com', { name: 'Acme', domain: 'acme.com' })
    const before = await read('Vendor.tsv')
    await tsv.setProvenance('Vendor', 'vendor_acme-com', 'name', {
      sourceUrl: 'https://acme.com/',
      quote: 'Acme\tInc',
      date: '2026-11-15',
      step: 'Vendor.products',
      version: '1',
    })
    await tsv.setProvenance('Vendor', 'vendor_acme-com', 'domain', {
      sourceUrl: 'https://acme.com/',
    })

    expect(await read('Vendor.tsv')).toBe(before)
    const again = createTsvProvider({ dir, schema: SCHEMA })
    expect(await again.getProvenance('Vendor', 'vendor_acme-com')).toEqual({
      name: {
        sourceUrl: 'https://acme.com/',
        quote: 'Acme\tInc',
        date: '2026-11-15',
        step: 'Vendor.products',
        version: '1',
      },
      domain: { sourceUrl: 'https://acme.com/' },
    })
    expect(await read('Vendor.prov.tsv')).toBe(
      'id\tfield\tsourceUrl\tquote\tdate\tstep\tversion\n' +
        'vendor_acme-com\tdomain\thttps://acme.com/\t\t\t\t\n' +
        'vendor_acme-com\tname\thttps://acme.com/\tAcme\\tInc\t2026-11-15\tVendor.products\t1\n'
    )
  })
})

describe('similarity', () => {
  const embedder = {
    model: 'kw',
    async embedTexts(texts: string[]) {
      return {
        embeddings: texts.map((t) => {
          const s = t.toLowerCase()
          return [s.includes('stripe') ? 1 : 0, s.includes('payments') ? 1 : 0, 0.1]
        }),
      }
    },
  }

  it('vectors live in a sidecar, never in the TSV', async () => {
    const tsv = createTsvProvider({ dir, schema: SCHEMA, embeddingProvider: embedder })
    await tsv.create('Vendor', 'vendor_stripe-com', { name: 'Stripe', domain: 'stripe.com' })
    await tsv.create('Vendor', 'vendor_adyen-com', { name: 'Adyen', domain: 'adyen.com' })
    const hits = await tsv.semanticSearch('Vendor', 'Stripe Payments', { minScore: 0.5 })
    expect(hits.map((h) => h.$id)).toEqual(['vendor_stripe-com'])
    expect(await read('Vendor.tsv')).not.toContain('0.1')
    expect((await read('Vendor.vectors.jsonl')).trim().split('\n')).toHaveLength(2)
  })

  it('without an embedder, similarity search returns nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const tsv = createTsvProvider({ dir, schema: SCHEMA })
    await tsv.create('Vendor', 'vendor_stripe-com', { name: 'Stripe', domain: 'stripe.com' })
    expect(tsv.embeddingStatus()).toEqual({ source: 'none' })
    expect(await tsv.semanticSearch('Vendor', 'Stripe')).toEqual([])
    warn.mockRestore()
  })

  it('normalised text search finds by name', async () => {
    const tsv = createTsvProvider({ dir, schema: SCHEMA })
    await tsv.create('Vendor', 'vendor_stripe-com', { name: 'Stripe', domain: 'stripe.com' })
    await tsv.create('Vendor', 'vendor_s', { name: 'Not Stripe Payments', domain: 's.com' })
    expect((await tsv.search('Vendor', '  STRIPE ')).map((r) => r['$id'])).toEqual([
      'vendor_stripe-com',
      'vendor_s',
    ])
  })
})

// =============================================================================
// The cascade against the TSV store
// =============================================================================

const stub: ValueGenerator = {
  async generate(request) {
    if (request.type === 'Vendor' && request.fieldName === 'name') return { value: 'Stripe, Inc.' }
    if (request.type === 'Vendor' && request.fieldName === 'domain') return { value: 'stripe.com' }
    return { value: `stub:${request.type}.${request.fieldName}` }
  },
  async generateItems(request) {
    if (request.fieldName === 'products')
      return [
        { name: 'Payments', slug: 'payments' },
        { name: 'Billing', slug: 'billing' },
      ]
    if (request.fieldName === 'offers') return [{ name: 'Checkout', sku: 'checkout' }]
    return []
  },
}

const CASCADE = {
  Vendor: {
    $key: 'domain',
    name: 'string',
    domain: 'string',
    products: ['What APIs does this vendor offer? ->Product'],
  },
  Product: {
    $key: ['vendor', 'slug'],
    name: 'string',
    slug: 'string',
    vendor: '<-Vendor',
    offers: ['How is it sold? ->Offer'],
  },
  Offer: { $key: 'sku', name: 'string', sku: 'string', seller: 'Who sells this? ~>Vendor' },
}

async function runCascade(provider: DBProvider): Promise<void> {
  setProvider(provider)
  configureAIGeneration({ enabled: false })
  setValueGenerator(stub)
  const { db } = DB(CASCADE)
  await db.Vendor.create({ name: 'Stripe', domain: 'stripe.com' }, { cascade: true, maxDepth: 3 })
}

const strip = (rows: Record<string, unknown>[]) =>
  rows.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest)

describe('cascade against the TSV store', () => {
  it('produces the same records as against the memory store', async () => {
    const memory = createMemoryProvider({ mockEmbeddings: false })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await runCascade(memory)
    const tsv = createTsvProvider({ dir, schema: CASCADE })
    await runCascade(tsv)
    warn.mockRestore()

    for (const type of ['Vendor', 'Product', 'Offer']) {
      const fromTsv = strip(await createTsvProvider({ dir, schema: CASCADE }).list(type))
      const fromMemory = strip(await memory.list(type)).sort((a, b) =>
        String(a['$id']) < String(b['$id']) ? -1 : 1
      )
      expect(fromTsv).toEqual(fromMemory)
    }
    expect((await memory.list('Product')).map((p) => p['$id']).sort()).toEqual([
      'product_vendor-stripe-com_billing',
      'product_vendor-stripe-com_payments',
    ])
  })

  it('ids are deterministic across runs in separate stores', async () => {
    const other = await mkdtemp(join(tmpdir(), 'aidb-tsv-'))
    try {
      await runCascade(createTsvProvider({ dir, schema: CASCADE }))
      await runCascade(createTsvProvider({ dir: other, schema: CASCADE }))
      for (const type of ['Vendor', 'Product', 'Offer']) {
        const a = (await createTsvProvider({ dir, schema: CASCADE }).list(type)).map(
          (r) => r['$id']
        )
        const b = (await createTsvProvider({ dir: other, schema: CASCADE }).list(type)).map(
          (r) => r['$id']
        )
        expect(a).toEqual(b)
        expect(a.length).toBeGreaterThan(0)
      }
    } finally {
      await rm(other, { recursive: true, force: true })
    }
  })

  it('a second run writes nothing: every file byte-identical and not rewritten', async () => {
    await runCascade(createTsvProvider({ dir, schema: CASCADE }))
    const before = await snapshot()
    const mtimes = Object.fromEntries(
      await Promise.all(
        Object.keys(before).map(async (f) => [f, (await stat(join(dir, f))).mtimeMs])
      )
    )
    expect(Object.keys(before)).toEqual(['Offer.tsv', 'Product.tsv', 'Vendor.tsv', '_edges.tsv'])

    await runCascade(createTsvProvider({ dir, schema: CASCADE }))

    expect(await snapshot()).toEqual(before)
    for (const f of Object.keys(before)) expect((await stat(join(dir, f))).mtimeMs).toBe(mtimes[f])
  })

  it('escalations are written to Escalation.tsv and listed from disk', async () => {
    const keyword = {
      model: 'kw',
      async embedTexts(texts: string[]) {
        return {
          embeddings: texts.map((t) => {
            const s = t.toLowerCase()
            return [s.includes('stripe') ? 1 : 0, s.includes('payments') ? 1 : 0, 0.1]
          }),
        }
      },
    }
    const schema = {
      Vendor: { $key: 'domain', $judgeFloor: 0.5, name: 'string', domain: 'string' },
      Product: { name: 'string', vendor: 'Who makes this? ~>Vendor' },
    }
    const tsv = createTsvProvider({ dir, schema, embeddingProvider: keyword })
    setProvider(tsv)
    configureAIGeneration({ enabled: false })
    const { db } = DB(schema)
    await db.Vendor.create({ name: 'Stripe', domain: 'stripe.com' })
    await db.Product.create({ name: 'Billing', vendorHint: 'Stripe Payments' })

    setProvider(createTsvProvider({ dir, schema }))
    const { escalations } = DB(schema)
    const listed = await escalations.list()
    expect(listed).toHaveLength(1)
    expect(listed[0]).toMatchObject({
      noun: 'Vendor',
      field: 'vendor',
      text: 'Stripe Payments',
      status: 'open',
      mechanism: 'adjudicator-unavailable',
    })
    expect(listed[0]!.candidates[0]).toMatchObject({ id: 'vendor_stripe-com', type: 'Vendor' })
    expect((await read('Escalation.tsv')).split('\n')[0]).toBe(
      'id\tstatus\tnoun\ttext\toperator\tfromType\tfromId\tfield\tmechanism\treason\tconfidence\tcandidates\tproposal\tcreatedAt\tupdatedAt'
    )
  })
})
