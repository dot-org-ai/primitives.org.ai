import { inspect } from 'node:util'
import { describe, expect, it } from 'vitest'
import { printableError, printableValue, thrownMessage } from '../src/index.js'

type WithErrors = Error & { errors: unknown[] }

/** How many errors a copy has inside, itself included */
function count(error: unknown): number {
  if (typeof error !== 'object' || error === null) return 0
  const { cause, errors = [] } = error as { cause?: unknown; errors?: unknown[] }
  return 1 + count(cause) + errors.reduce<number>((sum, inner) => sum + count(inner), 0)
}

describe('thrownMessage()', () => {
  it.each<[string, unknown, string]>([
    ['an error', new Error('offline'), 'offline'],
    [
      'an object',
      { error: { message: 'refused' }, status: 403, config: 'x' },
      'refused (status 403)',
    ],
    ['nothing', undefined, 'The tool failed without a message'],
    // Its text can have the code or status already
    ['a text with the status', { message: '429 busy', status: 429 }, '429 busy'],
    ['a text with the code', { message: 'E1: busy', code: 'E1', status: 5 }, 'E1: busy (status 5)'],
    [
      'a part of a word',
      { message: '4290 rows, E12', code: 'E1', status: 429 },
      '4290 rows, E12 (code E1, status 429)',
    ],
  ])('gives a text for %s', (_, thrown, text) => {
    expect(thrownMessage(thrown, 'The tool')).toBe(text)
  })
})

describe('a login in an address', () => {
  it.each([
    ['Failed to parse URL from https://u:s3cret@h/x', 'Failed to parse URL from https://h/x'],
    ['https://s3cret@h and postgres://u:s3cret@h:5432/db', 'https://h and postgres://h:5432/db'],
    ['HTTPS:/u:s3cret@h', 'HTTPS:/h'],
    ['https:\\\\u:s3cret@h', 'https:\\\\h'],
    ['"//u:s3cret@h/x"', '"//h/x"'],
    // Not encoded as an address needs it
    ['https://u:s3@cret@h', 'https://h'],
    ['https://u:s3/cret@h', 'https://h'],
    ['https://u:s3 cr#et@h: refused', 'https://h: refused'],
    ['https://u:/s3cret@h', 'https://h'],
    // The quote ends the address, so a later `@` is not of its login
    ['{"url":"https://u:s3cret@h","mail":"a@b.co"}', '{"url":"https://h","mail":"a@b.co"}'],
    ['<https://u:s3cret@h:80>, <a@b.co>', '<https://h:80>, <a@b.co>'],
    ['"https://u:s3"cr,et@h"', '"https://h"'],
    ['"https://u:s3",cret@h"', '"https://h"'],
    ['"https://s3"cret@h"', '"https://h"'],
    // Only the quote that opened the address closes it
    [`{"url":"https://tok')s3cret@h"}`, '{"url":"https://h"}'],
    [`"https://me:12',s3cret@h"`, '"https://h"'],
    [`{"url":"https://me:p@ss'),s3cret@h"}`, '{"url":"https://h"}'],
    ['{"url":"https://me:12\\"\\"s3cret@h"}', '{"url":"https://h"}'],
    ['{\\"url\\":\\"https://me:12\\"\\"s3cret@h\\"}', '{\\"url\\":\\"https://h\\"}'],
    ['{\\"url\\":\\"https://me:12",s3cret@h\\"}', '{\\"url\\":\\"https://h\\"}'],
    // A password after git@, which is no path
    ['ssh://git@x.com:s3cret@h/a', 'ssh://h/a'],
    ['{"url":"https://\\",s3cret@h"}', '{"url":"https://\\h"}'],
    ['"https://"",s3cret@h"', '"https://h"'],
    ['"https://",s3cret@h"', '"https://h"'],
    // A login that begins with the quote, encoded in JSON
    ['{"url":"postgres://\\"s3cret:pw@h/x"}', '{"url":"postgres://h/x"}'],
    ['{"url":"redis://\\"s3cret@h"}', '{"url":"redis://h"}'],
    ['{"url":"redis://\\",s3cret@h"}', '{"url":"redis://h"}'],
    ['git+ssh://git@x.com:s3/cret@h', 'git+ssh://h'],
    ['git+ssh://git@x.com:a/b s3cret@h', 'git+ssh://h'],
    ['ssh://git@x.com:s3 cret@h', 'ssh://h'],
    // The usual form of an address for git has a path after the colon
    ['git+ssh://git@h:org/repo.git from a@b.c', 'git+ssh://h:org/repo.git from a@b.c'],
    ['https://git@x.com:s3/cret@h', 'https://h'],
    // In the query of another address
    ['https://h/?to=https%3A%2F%2Fu%3As3cret%40h2%2Fx', 'https://h/?to=https%3A%2F%2Fh2%2Fx'],
  ])('is not in the text of %s', (message, text) => {
    expect(thrownMessage(new Error(message))).toBe(text)
    expect(thrownMessage(message)).toBe(text)
    const error = new Error(message, { cause: message })
    const copy = printableError(new AggregateError([error, message], message)) as WithErrors
    expect(copy.message).toBe(text)
    expect(copy.errors).toMatchObject([{ message: text, cause: text }, text])
    expect(copy.stack).toContain(text)
    expect(inspect(copy, { depth: 5 })).not.toMatch(/s3|cret/)
    // The error itself stays as it is
    expect(error.message).toBe(message)
  })

  it.each([
    'at run (file:///app/node_modules/.pnpm/vitest@3.0.0/node_modules/vitest/index.js:1:2)',
    'at run (http://localhost:3000/node_modules/@scope/pkg@1.0.0/index.js:1:2)',
    'at webpack-internal:///(rsc)/./node_modules/next@15/index.js:1:2',
    'at node_modules//@scope/pkg@1/index.js',
    'connect ECONNREFUSED http://[::1]:3000/pkg@1',
    'https://example.com: refused, ask admin@example.com',
    'https://example.com:443, ask admin@example.com',
    'fetch of https://esm.sh/zod@3 failed',
    '{"url":"https://example.com","mail":"a@b.co"}',
    '{"url":"https://example.com:443","mail":"a@b.co"}',
    '{\\"url\\":\\"https://example.com\\",\\"mail\\":\\"a@b.co\\"}',
    // An address without a host, in a list
    '["https://","me@x.com"]',
    '{"url":"https://", "mail":"me@x.com"}',
    '{\\"url\\":\\"https://\\",\\"mail\\":\\"me@x.com\\"}',
    'neither <https://>, <me@x.com>',
    '["redis://","me@x.com"]',
    '{\\"url\\":\\"redis://\\",\\"mail\\":\\"me@x.com\\"}',
    "fetch('https://example.com'), a@b.co",
    'see <https://example.com>, or ask <a@b.co>',
    'a: b@c',
  ])('is not seen in %s', (text) => {
    expect(thrownMessage(text)).toBe(text)
  })

  it('is taken out before a long text is cut', () => {
    const text = thrownMessage(`${'x'.repeat(985)} https://u:s3cret@h`)
    expect(text).not.toContain('s3')
  })

  it.each([
    'http:',
    '//',
    'http://',
    'http://a:b',
    'http://a:b ',
    ':%2F%2F',
    '%25',
    '@',
    'http://a@',
    '"http://a',
    '<http://',
    '"http://a",',
  ])('takes linear time for a long text of %s', (part) => {
    const time = (length: number) => {
      const text = part.repeat(length / part.length)
      const start = performance.now()
      thrownMessage(text)
      return performance.now() - start
    }
    time(100_000)
    // 20 times as long would take 400 times as long if the time were quadratic
    expect(time(2_000_000)).toBeLessThan(100 * Math.max(time(100_000), 5))
  })
})

describe('printableError()', () => {
  it('keeps few copies of an error that contains itself many times', () => {
    const error = new AggregateError([], 'All failed') as WithErrors
    error.errors = Array.from({ length: 10 }, () => error)
    error.cause = error
    const copy = printableError(error) as WithErrors
    expect(count(copy)).toBeLessThanOrEqual(50)
    // The nearest ones come first
    expect(copy.cause).toBeInstanceOf(Error)
    expect(copy.errors).toHaveLength(10)
    expect(inspect(copy, { depth: 10 })).toMatch(/\d+ more errors? left out/)
  })

  it('says how many inner errors it leaves out', () => {
    const errors = Array.from({ length: 13 }, (_, i) => new Error(`no ${i}`))
    const copy = printableError(new AggregateError(errors, 'All failed')) as WithErrors
    expect(copy.errors).toHaveLength(11)
    expect(copy.errors[9]).toMatchObject({ message: 'no 9' })
    expect(copy.errors[10]).toBe('3 more errors left out')

    const deep = Array.from({ length: 8 }).reduce<Error>(
      (inner) => new AggregateError([inner], 'outer'),
      new Error('inner')
    )
    expect(inspect(printableError(deep), { depth: 20 })).toContain('1 more error left out')
  })

  it('survives inner errors that cannot be read', () => {
    const errors: unknown[] = [new Error('first'), undefined, new Error('last')]
    Object.defineProperty(errors, 1, {
      get() {
        throw new Error('no')
      },
    })
    const { proxy, revoke } = Proxy.revocable([], {})
    revoke()
    const copy = printableError(new AggregateError([], 'All failed')) as WithErrors
    expect(copy.errors).toEqual([])
    for (const [inner, expected] of [
      [errors, ['first', 'last', '1 more error left out']],
      [
        [proxy, new Error('last')],
        [{}, 'last'],
      ],
      [proxy, undefined],
    ] as const) {
      const { errors: copies } = printableError(
        Object.assign(new Error('x'), { errors: inner })
      ) as WithErrors
      expect(copies?.map((each) => (each instanceof Error ? each.message : each))).toEqual(expected)
    }
    expect(() => printableError(Object.assign(new Error('x'), { cause: proxy }))).not.toThrow()
  })
  it('shortens long texts, but keeps where the error came from', () => {
    const long = 'x'.repeat(10_000_000)
    const error = Object.assign(new Error(`${long} https://u:s3cret@h`, { cause: long }), {
      code: long,
      errors: [long, new Error(long)],
    })
    const copy = printableError(error) as WithErrors
    const text = inspect(copy, { depth: 5, maxStringLength: null })
    expect(text.length).toBeLessThan(100_000)
    expect(copy.message).toMatch(/^x{10000}… \(9,990,010 more characters\)$/)
    expect(copy.stack).toMatch(
      /^Error: x{10000}… \(9,990,010 more characters\)\n +at .*thrown\.test/
    )
    expect(error.message).toHaveLength(10_000_019)
  })

  it('takes a login out before it shortens', () => {
    const text = 'x'.repeat(9_990) + ' https://u:s3cret@h'
    expect(inspect(printableError(new Error(text)))).not.toContain('s3')
  })
})

describe('printableValue()', () => {
  const headers = { authorization: 'Bearer hidden' }
  const failure = () => Object.assign(new Error('refused'), { headers })
  const text = (value: unknown) => inspect(printableValue(value), { depth: 30 })
  const trap = () => {
    throw new Error('trap')
  }

  it.each<[string, unknown]>([
    ['an error', failure()],
    ['an error in a field', { error: failure(), attempt: 2 }],
    ['an error in a list in a field', { details: { errors: [1, failure()] } }],
    [
      'an error behind an object without a prototype',
      Object.assign(Object.create(null), { e: failure() }),
    ],
  ])('leaves out the other fields of %s', (_, value) => {
    expect(text(value)).toContain('refused')
    expect(text(value)).not.toContain('hidden')
  })

  it('gives anything without an error as it is', () => {
    const circle: Record<string, unknown> = { list: [1, { a: 1 }], date: new Date(0) }
    circle['self'] = circle
    for (const value of [circle, [circle], 'a', 1, null, undefined, new Map(), trap]) {
      expect(printableValue(value)).toBe(value)
    }
  })

  it('keeps circles and repeated objects around an error, and changes nothing itself', () => {
    const error = failure()
    const value: Record<string, unknown> = { error, again: { error } }
    value['self'] = value
    const copy = printableValue(value) as typeof value
    expect(copy['self']).toBe(copy)
    expect(value['error']).toBe(error)
  })

  it('finds an error under a symbol and as a field of a list', () => {
    const key = Symbol('s')
    for (const value of [{ [key]: failure() }, Object.assign([1], { error: failure() })]) {
      expect(text(value)).toContain('refused')
      expect(text(value)).not.toContain('hidden')
    }
  })

  it('looks at no more than 10,000 values, and leaves the others out', () => {
    const rows = Array.from({ length: 1_000_000 }, (_, id) => ({ id }))
    const start = performance.now()
    const copy = printableValue({ rows, error: failure() }) as { rows: unknown[]; error: unknown }
    // It took 700 ms, but a busy computer can be slow
    expect(performance.now() - start).toBeLessThan(10_000)
    expect(copy.rows.length).toBeLessThan(10_000)
    expect(copy.rows.at(-1)).toMatch(/^\d+ more left out/)
    expect(copy.error).toMatchObject({ message: 'refused' })

    const few = Array.from({ length: 9_000 }, (_, i) => i)
    expect(printableValue(few)).toBe(few)
  })

  describe('prints an error at the upper levels beside', () => {
    const rows = (count: number) =>
      Array.from({ length: count }, (_, id) =>
        Object.fromEntries(Array.from({ length: 10 }, (_, column) => [`c${column}`, id]))
      )
    const deep = () => {
      let value: unknown = rows(1_000)
      for (let i = 0; i < 20; i++) value = { value, rows: rows(100) }
      return value
    }
    const byId = Object.fromEntries(rows(20_000).map((row, id) => [`id${id}`, row]))
    it.each<[string, () => Record<string, unknown>]>([
      ['a list', () => ({ rows: rows(1_000) })],
      ['many lists', () => Object.fromEntries(rows(50).map((_, i) => [`l${i}`, rows(1_000)]))],
      ['a deep value', () => ({ deep: deep() })],
      ['lists of lists', () => ({ grid: Array.from({ length: 200 }, () => [rows(200), rows(9)]) })],
      ['an object with many fields', () => ({ byId })],
      ['many fields of its own', () => byId],
    ])('%s, in any order', (_, create) => {
      const last = {
        error: failure(),
        ctx: { inner: { error: failure() } },
        errors: [failure()],
        jobId: 7,
      }
      const refused = { message: 'refused' }
      const { jobId, ...errors } = {
        error: refused,
        ctx: { inner: { error: refused } },
        errors: [refused],
        jobId: 7,
      }
      for (const value of [
        { ...create(), ...last },
        { ...last, ...create() },
      ]) {
        const copy = printableValue(value) as Record<string, unknown>
        if (create() === byId) expect(copy).toMatchObject({ error: refused })
        else expect(copy).toMatchObject({ ...errors, jobId })
        expect(inspect(copy, { depth: 30, maxArrayLength: null })).not.toContain('hidden')
      }
    })
  })

  it('keeps 99 items of a longer list and 1,000 fields of an object with an error, in their order', () => {
    const list = Array.from({ length: 500 }, (_, i) => i)
    const fields = Object.fromEntries(
      list.concat(list.map((i) => i + 500)).map((i) => [`f${i}`, i])
    )
    const value = { list, fields: { ...fields, last: 1, error: failure() } }
    const copy = printableValue(value) as typeof value
    expect(copy.list).toHaveLength(100)
    expect(copy.list.at(-1)).toBe('401 more left out')
    expect(Object.keys(copy.fields)).toEqual([...Object.keys(fields).slice(0, 999), 'error', '…'])
    expect(copy.fields).toMatchObject({ '…': '2 more left out' })
  })

  it.each<[number, number, string | undefined]>([
    [100, 0, undefined],
    [150, 0, '51 more left out'],
    [150, 98, '51 more left out'],
    [150, 120, '51 more left out, with an error'],
    [1_000_000, 200, '999901 more left out, with an error'],
  ])('shows what is left out of a list of %i items on the console', (count, place, note) => {
    const list: unknown[] = Array.from({ length: count }, (_, i) => i)
    list[place] = failure()
    const shown = inspect(printableValue({ list }), { depth: 30 })
    expect(shown).not.toMatch(/more item/)
    expect(/\d+ more left out[^']*/.exec(shown)?.[0]).toBe(note)
  })

  it('says that a value cannot be read', () => {
    const unreadable = new Proxy({}, { getPrototypeOf: trap, get: trap, ownKeys: trap })
    expect(printableValue({ a: unreadable })).toEqual({ a: '[a value that cannot be read]' })
    expect(printableValue(unreadable)).toBe('[a value that cannot be read]')
  })

  it('does not call a getter', () => {
    const value = Object.defineProperty({ error: failure() }, 'lazy', {
      get: trap,
      enumerable: true,
    })
    expect(text(value)).toContain('[Getter]')
  })

  it('leaves out what is nested too deeply to look at', () => {
    let value: unknown = failure()
    for (let i = 0; i < 20_000; i++) value = { value }
    expect(text(value)).toContain('[nested too deeply]')
    expect(text(value)).not.toContain('hidden')
  })

  it.each<[string, object]>([
    ['a value', {}],
    ['an error', failure()],
  ])('never throws for %s that cannot be read', (_, target) => {
    const proxy = new Proxy(target, { getPrototypeOf: trap })
    const locked = new Proxy(target, { getPrototypeOf: trap, get: trap, ownKeys: trap })
    const fields = new Proxy({ ...target }, { ownKeys: trap, get: trap })
    for (const value of [proxy, locked, fields]) {
      for (const each of [value, { value }, [value]]) expect(text(each)).not.toContain('hidden')
    }
  })
})
