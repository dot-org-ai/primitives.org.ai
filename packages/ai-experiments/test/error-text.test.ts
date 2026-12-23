/** What this package prints of an error. */
import { describe, expect, it } from 'vitest'
import { errorText } from '../src/error-text.js'

describe('the text of an error', () => {
  it.each<[string, unknown, string]>([
    ['an error', new TypeError('offline'), 'TypeError: offline'],
    ['an address with a login', new Error('no https://u:s3cret@h/x'), 'Error: no https://h/x'],
    [
      'an error with a cause',
      new TypeError('fetch failed', {
        cause: Object.assign(new Error('connect to https://u:s3cret@h'), { code: 'ECONNREFUSED' }),
      }),
      'TypeError: fetch failed (cause: ECONNREFUSED: connect to https://h)',
    ],
    ['a cause that is a text', new Error('a', { cause: 'b' }), 'Error: a (cause: b)'],
    ['a cause without a text', new Error('a', { cause: { headers: 's3cret' } }), 'Error: a'],
    ['a text', 'offline', 'offline'],
    ['nothing', undefined, 'undefined'],
    ['an object without a message', { headers: { key: 's3cret' } }, 'an error without a message'],
    [
      'a value that cannot be read',
      new Proxy(
        {},
        {
          get: () => {
            throw new Error('trap')
          },
        }
      ),
      'an error without a message',
    ],
    ['a long message', new Error('x'.repeat(2_000)), `Error: ${'x'.repeat(993)}`],
  ])('is short and has no other fields for %s', (_, error, text) => {
    expect(errorText(error)).toBe(text)
  })

  it.each([
    ['https://u:s3@cret@h', 'https://h'],
    ['https://u:s3/cret@h/x', 'https://h/x'],
    ['https://me@x.com:s3/cret@h', 'https://h'],
    ['https://s3cret@h:3000/@x/y', 'https://h:3000/@x/y'],
    ['https://u:s3 cret@h: refused', 'https://h: refused'],
    ['https://s3cret@h and postgres://u:s3cret@h:5432/db', 'https://h and postgres://h:5432/db'],
  ])('has no login for %s', (text, expected) => {
    expect(errorText(text)).not.toMatch(/s3|cret/)
    expect(errorText(text)).toBe(expected)
  })

  it.each([
    'http://h:3000/@x/y',
    'https://h/@ai-sdk/x@1',
    'at file:///app/node_modules/.pnpm/vitest@3.0.0/index.js:1:2',
    'at node_modules//@scope/pkg@1/index.js',
    'https://example.com: refused, ask admin@example.com',
    'connect ECONNREFUSED http://[::1]:3000/pkg@1',
  ])('leaves %s as it is', (text) => {
    expect(errorText(text)).toBe(text)
  })

  it.each(['//', '//a:b', '//a:b@', '//a', 'a@', '//a:1', '/'])(
    'takes linear time for a long text of %s',
    (part) => {
      const start = performance.now()
      errorText(part.repeat(1_000_000 / part.length))
      expect(performance.now() - start).toBeLessThan(5_000)
    }
  )
})
