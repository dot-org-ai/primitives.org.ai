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
    // Only the quote that opened the address closes it
    [`{"url":"https://tok')s3cret@h"}`, '{"url":"https://h"}'],
    [`"https://me:12',s3cret@h"`, '"https://h"'],
    [`{"url":"https://me:p@ss'),s3cret@h"}`, '{"url":"https://h"}'],
    ['{"url":"https://me:12\\"\\"s3cret@h"}', '{"url":"https://h"}'],
    ['{\\"url\\":\\"https://me:12\\"\\"s3cret@h\\"}', '{\\"url\\":\\"https://h\\"}'],
    ['{\\"url\\":\\"https://me:12",s3cret@h\\"}', '{\\"url\\":\\"https://h\\"}'],
    // A password after git@, which is no path
    ['ssh://git@x.com:s3cret@h/a', 'ssh://h/a'],
    ['{"url":"https://\\",s3cret@h"}', '{"url":"https://h"}'],
    ['"https://"",s3cret@h"', '"https://h"'],
    ['git+ssh://git@x.com:s3/cret@h', 'git+ssh://h'],
    ['git+ssh://git@x.com:a/b s3cret@h', 'git+ssh://h'],
    ['ssh://git@x.com:s3 cret@h', 'ssh://h'],
    ['git+ssh://git@h:org/repo.git from a@b.c', 'git+ssh://h:org/repo.git from a@b.c'],
    ['https://git@x.com:s3/cret@h', 'https://h'],
    // The quote ends the address, so a later `@` is not of its login
    ['{"url":"https://u:s3cret@h","mail":"a@b.co"}', '{"url":"https://h","mail":"a@b.co"}'],
    ['<https://u:s3cret@h:80>, <a@b.co>', '<https://h:80>, <a@b.co>'],
    ['"https://u:s3"cr,et@h"', '"https://h"'],
    ['"https://u:s3",cret@h"', '"https://h"'],
    ['"https://s3"cret@h"', '"https://h"'],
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
    '{"url":"https://example.com","mail":"a@b.co"}',
    '{"url":"https://example.com:443","mail":"a@b.co"}',
    '{\\"url\\":\\"https://example.com\\",\\"mail\\":\\"a@b.co\\"}',
    "fetch('https://example.com'), a@b.co",
    'see <https://example.com>, or ask <a@b.co>',
    '{"url":"https://example.com/a?b#c","mail":"a@b.co"}',
  ])('leaves %s as it is', (text) => {
    expect(errorText(text)).toBe(text)
  })

  it.each(['//', '//a:b', '//a:b@', '//a', 'a@', '//a:1', '/', '"//a', '"//a@', '"//a",'])(
    'takes linear time for a long text of %s',
    (part) => {
      const start = performance.now()
      errorText(part.repeat(1_000_000 / part.length))
      expect(performance.now() - start).toBeLessThan(10_000)
    }
  )
})
