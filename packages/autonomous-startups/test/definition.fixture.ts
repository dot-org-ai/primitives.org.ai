/** A definition whose paid operation takes two steps. Each call returns a new copy to change. */
export const sample = (): any => ({
  $context: 'https://schema.org.ai',
  $type: 'Startup',
  $id: 'https://example.com/test',
  format: 1,
  name: 'Test',
  description: 'A definition that only the tests use.',
  host: 'test.example',
  business: { customer: 'Nobody', seller: 'test-seller' },
  types: {
    Thing: { id: 'string', part: 'string', note: 'string?' },
    Part: { id: 'string', label: 'string', state: 'string' },
  },
  product: {
    name: 'Test',
    version: 1,
    release: 1,
    sources: {
      Thing: {
        dataset: 'https://example.com/things',
        key: ['id'],
        indexes: [],
        refresh: '1 day',
        credit: 'Test',
        limits: 'Test data.',
      },
      Part: {
        dataset: 'https://example.com/parts',
        key: ['id'],
        indexes: ['label', 'state'],
        refresh: '7 days',
        credit: 'Test',
        limits: 'Test data.',
      },
    },
    operations: {
      'Thing.get(id)': { returns: 'Thing', description: 'One thing.', access: 'anyone' },
      'Part.get(id)': { returns: 'Part', description: 'One part.', access: 'key' },
      'Part.find(label, state?)': {
        returns: 'Part[]',
        description: 'Parts with this label.',
        access: 'key',
        limit: 10,
      },
      'Thing.detail(id)': {
        returns: 'Part',
        description: 'The part of a thing.',
        access: 'key',
        steps: [
          { id: 'thing', use: 'Thing.get', with: { id: 'input.id' } },
          { id: 'part', use: 'Part.get', with: { id: 'thing.part' } },
        ],
      },
    },
    cases: {
      'Thing.get': {
        hit: { with: { id: 'thing-1' }, expect: { part: 'part-1' } },
        miss: { with: { id: 'thing-0' } },
      },
      'Part.get': {
        hit: { with: { id: 'part-1' }, expect: { label: 'label-1' } },
        miss: { with: { id: 'part-0' } },
      },
      'Part.find': {
        hit: { with: { label: 'label-1' }, expect: [{ id: 'part-1' }] },
        miss: { with: { label: 'label-0' } },
      },
      'Thing.detail': {
        hit: { with: { id: 'thing-1' }, expect: { label: 'label-1' } },
        miss: { with: { id: 'thing-0' } },
      },
    },
  },
  claim: { within: '24 hours' },
  free: { uses: 10, per: 'day' },
  offers: {
    basic: {
      revision: 1,
      terms: 'Test terms.',
      covers: ['Thing.detail'],
      includes: 100,
      price: { currency: 'USD', amount: 900 },
      every: 'month',
      ceiling: { currency: 'USD', amount: 900 },
    },
  },
})

/** Another one, as the text of a YAML file. */
export const sampleText = `# Only a test
$context: https://schema.org.ai
$type: Startup
$id: https://example.com/text
format: 1
name: Text
description: A definition that only the tests use.
host: text.example
business:
  customer: Nobody
  seller: test-seller
types:
  Thing:
    id: string
    label: string
    state: string?
product:
  name: Test
  version: 1
  release: 1
  sources:
    Thing:
      dataset: https://example.com/things
      key: [id]
      indexes: [label, state]
      refresh: 8 days
      credit: Test
      limits: Test data.
  operations:
    Thing.get(id):
      returns: Thing
      description: One thing.
      access: key
    Thing.find(label, state?):
      returns: Thing[]
      description: Things with this label.
      access: key
      limit: 25
  cases:
    Thing.get:
      hit:
        with: { id: thing-1 }
        expect: { id: thing-1, label: label-1 }
      miss:
        with: { id: '0' }
    Thing.find:
      hit:
        with: { label: label-1 }
        expect: [{ id: thing-1 }]
      miss:
        with: { label: label-0 }
claim:
  within: 24 hours
free:
  uses: 100
  per: day
offers:
  basic:
    revision: 1
    terms: Test terms.
    covers: [Thing.get, Thing.find]
    includes: 1000
    price: { currency: USD, amount: 500 }
    every: once
    expires: 365 days
    ceiling: { currency: USD, amount: 500 }
`

/** A definition whose records come from the file `code.mjs` beside it, as the text of a file. */
export const coded = (digest: string) => `$context: https://schema.org.ai
$type: Startup
$id: https://example.com/code
format: 1
name: Code
description: A definition that only the tests use.
host: code.example
business:
  customer: Nobody
  seller: test-seller
types:
  Thing:
    id: string
    valid: boolean
product:
  name: Test
  version: 1
  release: 1
  sources:
    Thing:
      code: ./code.mjs
      digest: ${digest}
      key: [id]
  operations:
    Thing.verify(id):
      returns: Thing
      description: One thing.
      access: key
  cases:
    Thing.verify:
      hit:
        with: { id: thing-1 }
        expect: { valid: true }
      miss:
        with: { id: thing-0 }
claim:
  within: 24 hours
free:
  uses: 10
  per: once
offers: {}
`
