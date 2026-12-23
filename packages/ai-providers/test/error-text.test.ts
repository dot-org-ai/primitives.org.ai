/** What this package prints of an error. */
import { describe, expect, it } from 'vitest'
import { errorText } from '../src/error-text.js'

describe('the text of an error', () => {
  it.each<[string, unknown, string]>([
    ['an error', new TypeError('offline'), 'TypeError: offline'],
    ['an address with a login', new Error('no https://u:s3cret@h/x'), 'Error: no https://h/x'],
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
})
