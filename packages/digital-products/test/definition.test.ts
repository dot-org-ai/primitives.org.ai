import { expect, it } from 'vitest'
import { checkProduct, type Product } from '../src/definition.js'

const types = {
  Author: { id: 'string', name: 'string', city: 'string?' },
  Post: { slug: 'string', author: 'string', title: 'string', day: 'date', tag: 'string?' },
}

const source = {
  dataset: 'https://example.com/data',
  refresh: '1 day',
  credit: 'Example',
  limits: 'None known.',
}

/** A new valid product each time, so that a test can change it. */
const product = () => ({
  name: 'Posts',
  version: 1,
  release: 1,
  sources: {
    Author: { ...source, key: ['id'], indexes: ['name'] as string[] },
    Post: { ...source, key: ['slug'], indexes: ['author', 'tag'] },
  } as Record<string, object>,
  operations: {
    'Author.get(id)': { returns: 'Author', description: 'One.', access: 'key' },
    'Post.get(slug)': { returns: 'Post', description: 'One.', access: 'anyone' },
    'Post.find(author, tag?)': {
      returns: 'Post[]',
      description: 'Some.',
      access: 'key',
      limit: 10,
    },
    'Post.writer(slug)': {
      returns: 'Author',
      description: 'Who wrote it.',
      access: 'account',
      steps: [
        { id: 'post', use: 'Post.get', with: { slug: 'input.slug' } },
        { id: 'author', use: 'Author.get', with: { id: 'post.author' } },
      ],
    },
  } as Record<string, Record<string, any>>,
  cases: {
    'Author.get': {
      hit: { with: { id: 'a' }, expect: { name: 'Ada' } },
      miss: { with: { id: '-' } },
    },
    'Post.get': {
      hit: { with: { slug: 'p' }, expect: { day: '2026-01-02' } },
      miss: { with: { slug: '-' } },
    },
    'Post.find': {
      hit: { with: { author: 'a' }, expect: [{ slug: 'p' }] },
      miss: { with: { author: '-' } },
    },
    'Post.writer': {
      hit: { with: { slug: 'p' }, expect: { id: 'a' } },
      miss: { with: { slug: '-' } },
    },
  } as Record<string, any>,
})
type Draft = ReturnType<typeof product>

const GET = 'Post.get(slug)'
const FIND = 'Post.find(author, tag?)'
const WRITER = 'Post.writer(slug)'

/** Gives an operation another signature, and keeps the rest. */
const rename = (draft: Draft, from: string, to: string) => {
  draft.operations[to] = draft.operations[from]!
  delete draft.operations[from]
}

const found = (value: unknown) =>
  checkProduct(value, types).map(({ code, path }) => `${code} ${path}`)
const op = (label: string, rest = '') => `product.operations["${label}"]${rest}`
const scene = (id: string, rest: string) => `product.cases["${id}"].${rest}`

it('accepts a valid product', () => {
  const valid = product() as unknown as Product
  expect(checkProduct(valid, types)).toEqual([])
})

/** Gives posts their own code, and an operation that only code can answer. */
const coded = (draft: Draft) => {
  const code = { code: './src/posts.mjs', digest: 'sha256:' + 'a'.repeat(64), key: ['slug'] }
  draft.sources['Post'] = code
  draft.operations[RANK] = {
    returns: 'Post[]',
    description: 'The best posts.',
    access: 'key',
    limit: 50,
  }
  draft.cases['Post.rank'] = {
    hit: { with: { title: 'a' }, expect: [{ slug: 'p' }] },
    miss: { with: { title: '-' } },
  }
  return code as Record<string, unknown>
}
const RANK = 'Post.rank(title, day?)'

it('accepts a source with code, any verb on it, and fields that are no index', () => {
  const draft = product()
  coded(draft)
  rename(draft, FIND, 'Post.find(author, title?)')
  expect(found(draft)).toEqual([])
  Object.assign(draft.sources['Post']!, {
    refresh: '1 day',
    indexes: [],
    credit: 'Us',
    limits: 'No.',
  })
  expect(found(draft)).toEqual([])
})

const refused: [string, (draft: Draft) => void, ...string[]][] = [
  [
    'a result declared nowhere',
    (d) => (d.operations[GET]!['returns'] = 'Page'),
    `undeclared-type ${op(GET, '.returns')}`,
  ],
  [
    'get that returns a list',
    (d) => (d.operations[GET]!['returns'] = 'Post[]'),
    `wrong-result ${op(GET, '.returns')}`,
  ],
  [
    'get with an input that is not the key',
    (d) => {
      rename(d, GET, 'Post.get(title)')
      d.cases['Post.get'] = {
        hit: { with: { title: 'p' }, expect: { day: '2026-01-02' } },
        miss: { with: { title: '-' } },
      }
      d.operations[WRITER]!['steps'][0].with = { title: 'input.slug' }
    },
    `wrong-key ${op('Post.get(title)')}`,
  ],
  [
    'get with an optional key',
    (d) => rename(d, GET, 'Post.get(slug?)'),
    `wrong-key ${op('Post.get(slug?)')}`,
  ],
  [
    'get with more than the key',
    (d) => rename(d, GET, 'Post.get(slug, tag?)'),
    `wrong-key ${op('Post.get(slug, tag?)')}`,
  ],
  [
    'find with an unindexed field',
    (d) => rename(d, FIND, 'Post.find(author, title?)'),
    `unindexed-field ${op('Post.find(author, title?)')}`,
  ],
  [
    'find without inputs, also from code',
    (d) => {
      coded(d)
      rename(d, FIND, 'Post.find()')
      d.cases['Post.find'] = { hit: { with: {}, expect: [{ slug: 'p' }] }, miss: { with: {} } }
    },
    `empty ${op('Post.find()')}`,
    `empty ${scene('Post.find', 'hit.with')}`,
    `empty ${scene('Post.find', 'miss.with')}`,
  ],
  [
    'find without a limit',
    (d) => delete d.operations[FIND]!['limit'],
    `missing-field ${op(FIND, '.limit')}`,
  ],
  [
    'a limit on get',
    (d) => (d.operations[GET]!['limit'] = 5),
    `unknown-field ${op(GET, '.limit')}`,
  ],
  [
    'a source for an undeclared type',
    (d) => (d.sources['Page'] = { ...source, key: ['id'], indexes: [] }),
    'undeclared-type product.sources.Page',
  ],
  [
    'a source key and index that are no fields',
    (d) => (d.sources['Author'] = { ...source, key: ['id'], indexes: ['age'] }),
    'undeclared-field product.sources.Author.indexes',
  ],
  [
    'a source key that is no field',
    (d) => (d.sources['Author'] = { ...source, key: ['code'], indexes: [] }),
    'undeclared-field product.sources.Author.key',
    `wrong-key ${op('Author.get(id)')}`,
  ],
  ['get without a source', (d) => delete d.sources['Author'], `no-source ${op('Author.get(id)')}`],
  [
    'a verb without steps',
    (d) => delete d.operations[WRITER]!['steps'],
    `missing-field ${op(WRITER, '.steps')}`,
  ],
  [
    'an empty list of steps',
    (d) => (d.operations[WRITER]!['steps'] = []),
    `empty ${op(WRITER, '.steps')}`,
  ],
  [
    'steps out of order',
    (d) => d.operations[WRITER]!['steps'].reverse(),
    `step-order ${op(WRITER, '.steps[0].with.id')}`,
    `wrong-result ${op(WRITER, '.returns')}`,
  ],
  [
    'a step that uses its own result',
    (d) => (d.operations[WRITER]!['steps'][1].with.id = 'author.id'),
    `step-order ${op(WRITER, '.steps[1].with.id')}`,
  ],
  [
    'a dropped step that a later one needs',
    (d) => d.operations[WRITER]!['steps'].shift(),
    `unknown-step ${op(WRITER, '.steps[0].with.id')}`,
  ],
  [
    'a step with an unknown operation',
    (d) => (d.operations[WRITER]!['steps'][0].use = 'Post.read'),
    `unknown-operation ${op(WRITER, '.steps[0].use')}`,
  ],
  [
    'a step without a needed input',
    (d) => (d.operations[WRITER]!['steps'][0].with = {}),
    `missing-input ${op(WRITER, '.steps[0].with.slug')}`,
  ],
  [
    'a step with an input of another type',
    (d) => (d.operations[WRITER]!['steps'][1].with.id = 'post.day'),
    `wrong-type ${op(WRITER, '.steps[1].with.id')}`,
  ],
  [
    'a step from a field that the record lacks',
    (d) => (d.operations[WRITER]!['steps'][1].with.id = 'post.writer'),
    `undeclared-field ${op(WRITER, '.steps[1].with.id')}`,
  ],
  [
    'a step from a list',
    (d) =>
      (d.operations[WRITER]!['steps'][0] = {
        id: 'post',
        use: 'Post.find',
        with: { author: 'input.slug' },
      }),
    `wrong-reference ${op(WRITER, '.steps[1].with.id')}`,
  ],
  [
    'an optional input for a needed one',
    (d) => rename(d, WRITER, 'Post.writer(slug?)'),
    `optional-input ${op('Post.writer(slug?)', '.steps[0].with.slug')}`,
  ],
  [
    'an operation that uses itself',
    (d) =>
      (d.operations[WRITER]!['steps'][1] = {
        id: 'author',
        use: 'Post.writer',
        with: { slug: 'post.slug' },
      }),
    `recursion ${op(WRITER, '.steps')}`,
  ],
  [
    'two operations that use each other',
    (d) => {
      const step = (use: string) => [{ id: 'one', use, with: { slug: 'input.slug' } }]
      d.operations[WRITER]!['steps'] = step('Post.editor')
      d.operations['Post.editor(slug)'] = { ...d.operations[WRITER], steps: step('Post.writer') }
      d.cases['Post.editor'] = d.cases['Post.writer']
    },
    `recursion ${op(WRITER, '.steps')}`,
    `recursion ${op('Post.editor(slug)', '.steps')}`,
  ],
  [
    'two signatures for one operation',
    (d) => (d.operations['Post.find(tag)'] = d.operations[FIND]!),
    `repeated ${op('Post.find(tag)')}`,
  ],
  [
    'an input that is no field of its type',
    (d) =>
      (d.operations['Post.find(author, tag?, color?)'] = d.operations[FIND]!) &&
      delete d.operations[FIND],
    `undeclared-field ${op('Post.find(author, tag?, color?)')}`,
    `unindexed-field ${op('Post.find(author, tag?, color?)')}`,
  ],
  [
    'no cases for an operation',
    (d) => delete d.cases['Post.get'],
    'missing-case product.cases["Post.get"]',
  ],
  ['no miss', (d) => delete d.cases['Post.get'].miss, `missing-field ${scene('Post.get', 'miss')}`],
  ['no hit', (d) => delete d.cases['Post.get'].hit, `missing-field ${scene('Post.get', 'hit')}`],
  [
    'cases for an unknown operation',
    (d) => (d.cases['Post.read'] = d.cases['Post.get']),
    'unknown-operation product.cases["Post.read"]',
  ],
  [
    'a case with an undeclared input',
    (d) => (d.cases['Post.get'].hit.with.title = 'p'),
    `undeclared-input ${scene('Post.get', 'hit.with.title')}`,
  ],
  [
    'a case without a needed input',
    (d) => (d.cases['Post.get'].miss.with = {}),
    `missing-input ${scene('Post.get', 'miss.with.slug')}`,
  ],
  [
    'a case input of the wrong type',
    (d) => (d.cases['Post.get'].hit.with.slug = 5),
    `wrong-type ${scene('Post.get', 'hit.with.slug')}`,
  ],
  [
    'a case input without text',
    (d) => (d.cases['Post.get'].miss.with.slug = ' '),
    `empty ${scene('Post.get', 'miss.with.slug')}`,
  ],
  [
    'an expected field that is undeclared',
    (d) => (d.cases['Post.get'].hit.expect = { color: 'red' }),
    `undeclared-field ${scene('Post.get', 'hit.expect.color')}`,
  ],
  [
    'an expected value of the wrong type',
    (d) => (d.cases['Post.find'].hit.expect = [{ day: 5 }]),
    `wrong-type ${scene('Post.find', 'hit.expect[0].day')}`,
  ],
  [
    'an expected record for a page',
    (d) => (d.cases['Post.find'].hit.expect = { slug: 'p' }),
    `wrong-type ${scene('Post.find', 'hit.expect')}`,
  ],
  [
    'the reserved access internal, and nothing that uses it',
    (d) => (d.operations['Author.get(id)']!['access'] = 'internal'),
    `reserved-access ${op('Author.get(id)', '.access')}`,
  ],
  [
    'a day that does not exist, as an input and in a result',
    (d) => {
      coded(d)
      d.cases['Post.rank'].miss.with.day = '2026-02-30'
      d.cases['Post.rank'].hit.expect = [{ day: 'yesterday' }]
    },
    `wrong-type ${scene('Post.rank', 'hit.expect[0].day')}`,
    `wrong-type ${scene('Post.rank', 'miss.with.day')}`,
  ],
  [
    'an unknown access',
    (d) => (d.operations[GET]!['access'] = 'admin'),
    `wrong-value ${op(GET, '.access')}`,
  ],
  [
    'a limit above 50',
    (d) => (d.operations[FIND]!['limit'] = 51),
    `wrong-type ${op(FIND, '.limit')}`,
  ],
  [
    'looser access than that of a step',
    (d) => (d.operations[WRITER]!['access'] = 'anyone'),
    `looser-access ${op(WRITER, '.access')}`,
  ],
  [
    'a find call without any input',
    (d) => {
      rename(d, FIND, 'Post.find(author?)')
      d.cases['Post.find'].miss.with = {}
    },
    `empty ${scene('Post.find', 'miss.with')}`,
  ],
  [
    'a source with both a dataset and code',
    (d) => (coded(d)['dataset'] = source.dataset),
    'unknown-field product.sources.Post.dataset',
  ],
  [
    'a live source, which is reserved, and nothing that uses it',
    (d) => {
      coded(d)
      d.sources['Post'] = { live: 'https://api.example.com/posts', key: ['slug'] }
    },
    'reserved-source product.sources.Post.live',
  ],
  [
    'code without a digest',
    (d) => delete coded(d)['digest'],
    'missing-field product.sources.Post.digest',
  ],
  [
    'another digest',
    (d) => (coded(d)['digest'] = 'md5:' + 'a'.repeat(32)),
    'wrong-value product.sources.Post.digest',
  ],
  ['code without a key', (d) => delete coded(d)['key'], 'missing-field product.sources.Post.key'],
  [
    'a list from code without a limit',
    (d) => {
      coded(d)
      delete d.operations[RANK]!['limit']
    },
    `missing-field ${op(RANK, '.limit')}`,
  ],
  [
    'a limit for one record from code',
    (d) => {
      coded(d)
      d.operations[RANK]!['returns'] = 'Post'
      d.cases['Post.rank'].hit.expect = { slug: 'p' }
    },
    `unknown-field ${op(RANK, '.limit')}`,
  ],
  [
    'a wrong signature',
    (d) => rename(d, WRITER, 'Post.writer'),
    `wrong-signature ${op('Post.writer')}`,
    'unknown-operation product.cases["Post.writer"]',
  ],
  ['an unknown field', (d) => Object.assign(d, { price: 5 }), 'unknown-field product.price'],
]

it.each(refused)('refuses %s', (_name, change, ...problems) => {
  const draft = product()
  change(draft)
  expect(found(draft)).toEqual(problems)
})

it.each(['int', 'number', 'boolean', '->Author', 'string[]'])(
  'refuses %s as a field of a dataset or an input, but not as a result of code',
  (type) => {
    const check = (draft: Draft) =>
      checkProduct(draft, { ...types, Post: { ...types.Post, tag: type } }).map(({ code }) => code)
    expect(check(product())).toEqual(['not-text', 'not-text'])
    const draft = product()
    coded(draft)
    rename(draft, FIND, 'Post.find(author)')
    expect(check(draft)).toEqual([])
  }
)

it('accepts two operations with the same inputs', () => {
  const draft = product()
  draft.operations['Post.author(slug)'] = draft.operations[WRITER]!
  draft.cases['Post.author'] = draft.cases['Post.writer']
  expect(found(draft)).toEqual([])
})

it.each(['cursor', 'scope', 'spend'])('refuses an input named %s', (name) => {
  const draft = product()
  coded(draft)
  rename(draft, RANK, `Post.rank(title, ${name}?)`)
  const problems = checkProduct(draft, { ...types, Post: { ...types.Post, [name]: 'string' } })
  expect(problems.map(({ code }) => code)).toEqual(['reserved-input'])
})

it.each([
  './posts.ts',
  './posts',
  './posts.json',
  '../posts.mjs',
  './../posts.mjs',
  './a/../../posts.mjs',
  '/etc/posts.mjs',
  'posts.mjs',
  './',
  './a//b.mjs',
  './.env',
  './a\\..\\b.mjs',
  './%2e%2e/b.mjs',
  'https://example.com/posts.mjs',
  'file:///posts.mjs',
  './' + 'a/'.repeat(5000),
  5,
])('refuses code at %.30s', (path) => {
  const draft = product()
  coded(draft)['code'] = path
  expect(found(draft)).toEqual(['wrong-value product.sources.Post.code'])
})

it('never throws', () => {
  const values = [null, undefined, 5, 'a', [], {}, NaN, () => 1, new Map(), [[]]]
  const keys = ['name', 'sources', 'operations', 'cases'] as const
  for (const value of values) {
    expect(checkProduct(value, value)).not.toEqual([])
    for (const key of keys) {
      if (key === 'name' && value === 'a') continue
      expect(found({ ...product(), [key]: value })).not.toEqual([])
    }
    for (const key of ['returns', 'access', 'steps']) {
      const draft = product()
      draft.operations[WRITER]![key] = value
      expect(found(draft)).not.toEqual([])
    }
    const draft = product()
    draft.operations[WRITER]!['steps'][0] = value
    expect(found(draft)).not.toEqual([])
  }
  const reserved = JSON.parse('{"__proto__":{},"constructor":{},"toString":{}}')
  for (const key of keys) expect(found({ ...product(), [key]: reserved })).not.toEqual([])
})
