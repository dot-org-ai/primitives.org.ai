/** Anyone can write a From header, so none may take long to read. Runs in Node, for `expectFast()`. */
import { it } from 'vitest'
import { parseApprovalReply } from '../src/transports/email.js'
import { expectFast } from './support/speed.js'

it('reads long From headers in linear time', async () => {
  for (const part of [
    '"',
    String.raw`\"`,
    '"\\',
    '(',
    '@',
    '@ ',
    '. ',
    ' ',
    '<',
    'a@b.',
    ',',
    '\n ',
    '[(',
    ')',
    '＂',
    'a\u0301\u0323',
    '\u0301\u0323',
    '\ufdfa',
    '=?',
    '?=',
    '=?utf-8?q?',
    '=?utf-8?q?a?=,',
    '=?utf-8?b?QQ==?=,',
    '=?big5?q?a?= ',
    '=?=',
  ]) {
    for (const start of ['', '"', '(', '@', '@.', ',=?']) {
      const fill = (length: number) =>
        `${(start + part.repeat(length)).slice(0, length)} <ann@example.com>`
      await expectFast(JSON.stringify(start + part), 200_000, fill, (from) =>
        parseApprovalReply({ from, verifiedDomain: 'example.com', to: '', subject: '', text: '' })
      )
    }
  }
})
