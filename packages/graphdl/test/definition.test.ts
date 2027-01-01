import { describe, expect, it } from 'vitest'
import {
  Checker,
  minutesOf,
  checkData,
  fitsField,
  parseOperation,
  parseResult,
  parseTypes,
  readData,
} from '../src/definition.js'

const paths = (problems: readonly { path: string }[]) => problems.map(({ path }) => path)

describe('parseOperation', () => {
  it('reads the type, verb and inputs', () => {
    expect(parseOperation('Post.find(author, tag?)')).toEqual({
      id: 'Post.find',
      type: 'Post',
      verb: 'find',
      inputs: [
        { name: 'author', optional: false },
        { name: 'tag', optional: true },
      ],
    })
    expect(parseOperation('Post.count()')?.inputs).toEqual([])
  })

  it.each([
    '',
    'Post.find',
    'post.find(a)',
    'Post.Find(a)',
    'Post.find(a',
    'Post.find(a,)',
    'Post.find(a, a?)',
    'Post.find(a??)',
    'Post.find(constructor)',
    'Post.constructor(a)',
    'Post.find(a) ',
    'Post.find((a))',
    'Post.find(' + 'a,'.repeat(50_000),
  ])('refuses %.40s', (text) => expect(parseOperation(text)).toBeUndefined())
})

it('reads one result or a list', () => {
  expect(parseResult('Post')).toEqual({ type: 'Post', list: false })
  expect(parseResult('Post[]')).toEqual({ type: 'Post', list: true })
  for (const text of ['post', 'Post[][]', 'Post?', '']) expect(parseResult(text)).toBeUndefined()
})

describe('parseTypes', () => {
  it('accepts fields as Graph has them', () => {
    const { graph, problems } = parseTypes({
      Post: {
        id: 'string',
        tags: 'string[]',
        views: 'int?',
        author: '->User',
        meta: 'map<string, int>',
      },
      User: { name: 'string', posts: ['->Post'] },
    })
    expect(problems).toEqual([])
    expect(graph.entities.get('Post')?.fields.get('views')?.isOptional).toBe(true)
  })

  it('reports every wrong name and field type', () => {
    const { problems } = parseTypes({
      post: { id: 'string' },
      Empty: {},
      Post: {
        id: 'sting',
        text: 'Some words',
        author: '->Nobody',
        status: 'enum<Status>',
        tags: 'list<Nothing>',
        both: 'string!?',
        $index: [['id']],
        constructor: 'string',
        number: 5,
        long: 'a'.repeat(501),
        backs: '->Post.a|Empty',
      },
    })
    expect(paths(problems).sort()).toEqual(
      [
        'types.post',
        'types.Empty',
        ...['id', 'text', 'author', 'status', 'tags', 'both', '$index', 'constructor'],
        ...['number', 'long', 'backs'],
      ]
        .map((name) => (name.startsWith('types') ? name : `types.Post.${name}`))
        .sort()
    )
  })

  it('refuses a list, a text and nothing', () => {
    for (const types of [[], 'Post', null, undefined, {}]) {
      expect(parseTypes(types).problems).toHaveLength(1)
    }
  })
})

it('knows which JSON values fit a field', () => {
  const { graph } = parseTypes({
    A: { text: 'string', whole: 'int', real: 'number', yes: 'boolean', many: 'string[]', a: '->A' },
  })
  const fits = (name: string, value: unknown) =>
    fitsField(graph.entities.get('A')!.fields.get(name)!, value)
  expect([fits('text', 'a'), fits('text', 1), fits('text', null)]).toEqual([true, false, false])
  expect([fits('whole', 1), fits('whole', 1.5), fits('real', 1.5)]).toEqual([true, false, true])
  expect([fits('yes', true), fits('yes', 'true')]).toEqual([true, false])
  expect([fits('many', ['a']), fits('many', 'a'), fits('many', [1])]).toEqual([true, false, false])
  expect([fits('a', 'id'), fits('a', { text: 'a' }), fits('a', 1)]).toEqual([true, true, false])
})

it('refuses hidden characters in text, and text that is too short', () => {
  const codes = (text: string, least?: number) => {
    const checker = new Checker()
    checker.text(text, 'name', least)
    return checker.problems.map(({ code }) => code)
  }
  expect([codes('Zoë’s – 名前'), codes('a', 1), codes('a', 2)]).toEqual([[], [], ['too-short']])
  const hidden = ['a\nb', 'a\u0000', 'a\u007f', 'a\u009b', 'a\u202eb', 'a\u2066b']
  for (const text of hidden) expect(codes(text), text).toEqual(['hidden-character'])
})

it('compares durations by their length', () => {
  expect(['7 days', '168 hours', '1 hour', '60 minutes'].map(minutesOf)).toEqual([
    10080, 10080, 60, 60,
  ])
})

it('takes only real days and times in UTC', () => {
  const { graph } = parseTypes({ A: { day: 'date', time: 'datetime?', days: 'date[]' } })
  const fits = (name: string) => (value: unknown) =>
    fitsField(graph.entities.get('A')!.fields.get(name)!, value)
  for (const day of ['2026-01-31', '2024-02-29', '1999-12-31']) {
    expect(fits('day')(day), day).toBe(true)
    for (const time of ['T00:00:00Z', 'T23:59:59Z', 'T09:30:00.123456Z']) {
      expect(fits('time')(day + time), day + time).toBe(true)
    }
    expect(fits('time')(day)).toBe(false)
  }
  const days = ['2026-02-30', '2025-02-29', '2026-13-01', '2026-00-10', '2026-01-00', '2026-1-31']
  const others = [
    'yesterday',
    '',
    '20260131',
    '31-01-2026',
    '2026-01-31 ',
    '2026-01-31T00:00:00Z',
    5,
  ]
  for (const day of [...days, ...others]) expect(fits('day')(day), String(day)).toBe(false)
  const times = ['24:00:00Z', '09:60:00Z', '23:59:60Z', '09:30Z', '09:30:00', '09:30:00+01:00']
  for (const time of [...times, '09:30:00.Z', '09:30:00z']) {
    expect(fits('time')('2026-01-31T' + time), time).toBe(false)
  }
  for (const day of days) expect(fits('time')(day + 'T09:30:00Z'), day).toBe(false)
  expect([fits('days')(['2026-01-31']), fits('days')(['2026-02-30'])]).toEqual([true, false])
})

describe('readData', () => {
  it('copies data and reports each value that is none', () => {
    const value = {
      fine: [1, 'a', null, true],
      nan: NaN,
      big: 2 ** 53,
      gone: undefined,
      run: () => 1,
      date: new Date(),
      get secret() {
        throw Error('must not run')
      },
      list: [1, , 3], // eslint-disable-line no-sparse-arrays
      [Symbol('s')]: 1,
    }
    const { data, problems } = readData(value, 'v')
    expect(data).toMatchObject({ fine: [1, 'a', null, true], nan: null, list: [1, null, 3] })
    expect(paths(problems)).toEqual([
      'v.nan',
      'v.big',
      'v.gone',
      'v.run',
      'v.date',
      'v.secret',
      'v.list[1]',
      'v',
    ])
  })

  it('refuses what it cannot copy, without throwing', () => {
    const cycle: Record<string, unknown> = {}
    cycle['again'] = { cycle }
    let deep: unknown = 1
    for (let i = 0; i < 100_000; i++) deep = [deep]
    const revoked = Proxy.revocable({}, {})
    revoked.revoke()
    const hostile = new Proxy(
      {},
      {
        ownKeys: () => {
          throw Error('no')
        },
      }
    )
    const wide = Object.fromEntries(Array.from({ length: 70_000 }, (_, i) => [`k${i}`, 1]))
    const long = { ['a'.repeat(501)]: 1 }
    const shared = Array.from({ length: 20 }).reduce<unknown>((inner) => [inner, inner], 'a')
    const all = [
      cycle,
      deep,
      revoked.proxy,
      hostile,
      wide,
      long,
      shared,
      'a'.repeat(70_000),
      new Array(4e9),
    ]
    for (const value of all) {
      const { data, problems } = readData(value)
      expect(data).toBeUndefined()
      expect(problems).toHaveLength(1)
    }
  })

  it('refuses a field that would change the prototype', () => {
    const { problems } = readData(JSON.parse('{"__proto__":{"admin":true},"a":{"__proto__":1}}'))
    expect(paths(problems)).toEqual(['["__proto__"]', 'a["__proto__"]'])
  })

  it('reports a bad value once, and still checks the rest', () => {
    const problems = checkData({ count: NaN, name: 5 }, '', (checker, data) => {
      const row = checker.fields(data, '', ['count', 'name', 'more'])
      checker.whole(row?.count, 'count')
      checker.text(row?.name, 'name')
    })
    expect(paths(problems)).toEqual(['count', 'more', 'name'])
  })
})
