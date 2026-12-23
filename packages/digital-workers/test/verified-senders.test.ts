/** Anyone can write a From header, so an email decides nothing unless the host verified it. */
import { describe, expect, it, vi } from 'vitest'
import { createHumanRequestProcessor, InMemoryRequestStore } from '../src/runtime.js'
import { expectFast } from './support/speed.js'
import {
  createEmailTransportWithProvider,
  isApproved,
  isRejected,
  parseApprovalReply,
} from '../src/transports/email.js'

const email = createEmailTransportWithProvider({
  name: 'test',
  send: async () => ({ success: true, messageId: 'mail_1' }),
})

const ask = async (data: { type?: 'approval' | 'question'; responders?: string[] } = {}) => {
  const store = new InMemoryRequestStore()
  const onComplete = vi.fn()
  const processor = createHumanRequestProcessor({ store, transports: { email }, onComplete })
  const { requestId } = await processor.submitRequest({
    type: 'approval',
    target: 'ann@example.com',
    content: 'Pay invoice 7',
    transport: 'email',
    ...data,
  })
  const reply = (fields: { from?: string; content?: string; verifiedDomain?: unknown }) =>
    processor.handleWebhook('email', {
      type: 'email_reply',
      requestId: requestId!,
      from: 'ann@example.com',
      content: 'APPROVED',
      ...(fields as { verifiedDomain?: string }),
    })
  return { reply, onComplete, request: () => store.get(requestId!) }
}

/** What a host may pass when it did not verify the domain in From */
const unverified: Array<[string, unknown]> = [
  ['nothing', undefined],
  ['null', null],
  ['an empty domain', ''],
  ['a boolean', true],
  ['the domain of the envelope sender', 'attacker.test'],
  ['a parent domain', 'com'],
  ['a domain with the same ending', 'notexample.com'],
  ['a header', 'mx.example.com; dmarc=pass header.from=example.com'],
]

describe('HumanRequestProcessor', () => {
  it.each(unverified)('leaves the request pending when given %s', async (_name, verifiedDomain) => {
    for (const type of ['approval', 'question'] as const) {
      for (const content of ['APPROVED', 'REJECTED']) {
        const { reply, request, onComplete } = await ask({ type })
        const result = await reply({ content, verifiedDomain })
        expect(result.success).toBe(false)
        expect(result.error).toMatch(/verifiedDomain/)
        expect(await request()).toMatchObject({ status: 'pending' })
        expect(await request()).not.toHaveProperty('result')
        expect(onComplete).not.toHaveBeenCalled()
      }
    }
  })

  it.each(['example.com', 'Example.COM', ' example.com '])(
    'accepts a reply when the host verified %j',
    async (verifiedDomain) => {
      const { reply, request } = await ask()
      // An unverified copy first must not use up the request
      await reply({})
      expect(await reply({ from: 'Ann <Ann@Example.com>', verifiedDomain })).toMatchObject({
        success: true,
      })
      expect((await request())?.result?.approved).toBe(true)
    }
  )

  it.each([
    'eve@attacker.test, Ann <ann@example.com>',
    'eve@example.com, Ann <ann@example.com>',
    'Eve <eve@example.com>, Ann <ann@example.com>',
    'Ann <ann@example.com>, Eve <eve@example.com>',
    String.raw`"a\"" <eve@attacker.test>, "b" <ann@example.com>`,
    String.raw`"a\\\"" <eve@attacker.test>, "b" <ann@example.com>`,
    '(") eve@attacker.test, (") <ann@example.com>',
    '(") <eve@attacker.test>, (") Ann <ann@example.com>',
    String.raw`(\) eve@attacker.test, (\) <ann@example.com>`,
    'eve@attacker.test <ann@example.com>',
    '"Eve" eve@attacker.test <ann@example.com>',
    'eve @ attacker.test <ann@example.com>',
    'eve @ attacker . test <ann@example.com>',
    'eve @ (x) attacker <ann@example.com>',
    '<eve@attacker.test> <ann@example.com>',
    'eve@attacker.test (<ann@example.com>',
    'eve @ attacker (<ann@example.com>',
    'eve@[<ann@example.com>',
    '"eve@attacker.test", <ann@example.com>',
    String.raw`\"eve@attacker.test" <ann@example.com>`,
    '"eve@attacker.test") <ann@example.com>',
    '=?utf-8?q?eve=40attacker.test?=] <ann@example.com>',
    '=?utf-8?q?eve=40attacker.test?=) <ann@example.com>',
    '=?utf-8?q?eve=40attacker.test?=( <ann@example.com>',
    '=?utf-8?q?eve=40attacker.test?= ([)] <ann@example.com>',
    '=?utf-8?q?eve=40attacker.test?=, <ann@example.com>',
    '=?utf-8?q?eve=40attacker.test?=[] <ann@example.com>',
    ':=?utf-8?q?eve=40attacker.test?=: <ann@example.com>',
    '=?utf-8?q?eve=40attacker.test?=@a <ann@example.com>',
    // The signs that make an address, in every way that an encoded word can hold them
    '=?utf-8?q?M=C3=BCller?= @ Acme, Ann <ann@example.com>',
    '=?utf-8?b?ZXZlQGF0dGFja2VyLnRlc3Q=?=, <ann@example.com>',
    '=?utf-8*en?q?eve=40attacker.test?=, <ann@example.com>',
    '=?utf-8?q?eve=EF=BC=A0attacker.test?=, <ann@example.com>',
    '=?shift_jis?q?eve=81=97attacker.test?=, <ann@example.com>',
    '=?utf-8?q?=22?= eve, <ann@example.com>',
    '=?utf-8?q?=3Ceve=3E?=, <ann@example.com>',
    '=?utf-8?q?=5C?=, <ann@example.com>',
    '=?utf-8?q?Ann=0D=0A?=, <ann@example.com>',
    '=?utf-7?q?eve+AEA-attacker.test?=, <ann@example.com>',
    '=?unknown-8bit?q?eve?=, <ann@example.com>',
    '=?utf-16le?b?ZQB2AGUAQAA=?=, <ann@example.com>',
    // Software that does not know the charset reads the bytes as ASCII
    '=?iso-2022-jp?q?=1B$Beve=40attacker.testx=1B(B?=, <ann@example.com>',
    // Words that software decodes in different ways, or joins before it decodes them
    '=?utf-8?q?eve=4?= =?utf-8?q?0attacker.test?=, <ann@example.com>',
    '=?utf-8?q?=EF=BC?= =?utf-8?q?=A0?=, <ann@example.com>',
    '=?utf-8?b?QU?= =?utf-8?b?BB?=, <ann@example.com>',
    '=?utf-8?b?QQ==?= =?utf-8?b?QUJD?=, <ann@example.com>',
    '=?utf-8?b?!!!!?=, <ann@example.com>',
    '=?utf-8?q?eve=40attacker.test =?=, <ann@example.com>',
    '"=?utf-8?q?eve["?= <ann@example.com>',
    '=?utf-8?q?eve"?="=?utf-8?q?eve=40attacker.test?= <ann@example.com>',
    '=?utf-8?x?eve?=, <ann@example.com>',
    '=?utf-8?q?eve, <ann@example.com>',
    String.raw`"=\?utf-8?q?eve=40attacker.test?=", <ann@example.com>`,
    'eve@attacker.test\u037e <ann@example.com>',
    '=?utf-8?q?eve=40attacker.test?=， <ann@example.com>',
    'eve@attacker) <ann@example.com>',
    'eve@attacker。test <ann@example.com>',
    'eve@attacker｡test <ann@example.com>',
    'eve＠attacker.test, <ann@example.com>',
    'eve＠attacker．test <ann@example.com>',
    '＂ eve@attacker.test ＂ <ann@example.com>',
    '＜eve@attacker.test＞ <ann@example.com>',
    'Staff: eve@attacker.test; <ann@example.com>',
    'eve@attacker.test\nFrom: Ann <ann@example.com>',
    'Eve\r\nFrom: Ann <ann@example.com>',
    '"Eve <ann@example.com>',
  ])('refuses the From header %j, which may name somebody else', async (from) => {
    const { reply, request } = await ask()
    for (const verifiedDomain of ['attacker.test', 'example.com']) {
      expect((await reply({ from, verifiedDomain })).success).toBe(false)
    }
    expect((await request())?.status).toBe('pending')
  })

  it.each([
    'ann@example.com',
    '<ann@example.com>',
    '"Lee, Ann" <ann@example.com>',
    'Lee, Ann <ann@example.com>',
    String.raw`"Ann \"A\" Lee" <ann@example.com>`,
    'Ann "A" Lee <ann@example.com>',
    'Ann Lee (Legal) <ann@example.com>',
    '"Ann (Legal; \'A\')" <ann@example.com>',
    '"ann@example.com" <ann@example.com>',
    'ann@example.com <ann@example.com>',
    '"Lee, Ann @ Acme.com" <ann@example.com>',
    '"eve@attacker.test" <ann@example.com>',
    'Ann @ Acme <ann@example.com>',
    'Ann @ Acme Inc. <ann@example.com>',
    'Dr. Ann Lee, Ph.D. <ann@example.com>',
    '=?utf-8?q?Ann_=22A=22_Lee?= <ann@example.com>',
    'Ann Lee [Acme] <ann@example.com>',
    'Ann Lee (she/her) <ann@example.com>',
    '"Lee, Ann (Legal)" <ann@example.com>',
    '"\'Ann Lee\' via Approvals" <ann@example.com>',
    'Ann Lee/NY/Acme <ann@example.com>',
    'Ann Lee - Acme, Inc. <ann@example.com>',
    "O'Brien, Ann <ann@example.com>",
    'Dr. Ann B. Lee <ann@example.com>',
    'Ann :) <ann@example.com>',
    'Ann [: <ann@example.com>',
    '李安 <ann@example.com>',
    '李安（法务），北京 <ann@example.com>',
    '山田・花子【営業】 <ann@example.com>',
    '株式会社Ａｃｍｅ。山田 <ann@example.com>',
    '"=?utf-8?B?5p2O5a6J?=, Ann" <ann@example.com>',
    '㈱山田 <ann@example.com>',
    '=?utf-8?B?5p2O5a6J?= <ann@example.com>',
    '=?utf-8?B?5p2O?=\r\n =?utf-8?B?5a6J?=\r\n\t(Legal)\r\n <ann@example.com>',
    'Ann Lee\r\n <ann@example.com>',
    // Python 3.9 rewrites `"Ann Müller [Acme]"` like this, without the quotes
    'Ann =?utf-8?q?M=C3=BCller?= [Acme] <ann@example.com>',
    '=?utf-8?q?M=C3=BCller?=, Ann <ann@example.com>',
    '=?utf-8?q?M=C3=BCller=2C?= Ann: Legal <ann@example.com>',
    '=?UTF-8?B?TcO8bGxlcg==?=, Ann <ann@example.com>',
    '=?iso-8859-1?Q?M=FCller?=, Ann <ann@example.com>',
    '=?windows-1252?Q?M=FCller?=, Ann <ann@example.com>',
    '=?utf-8?B?5p2O?= =?utf-8?B?5a6J?= [Acme] <ann@example.com>',
    '=?gb2312?B?wO6wsg==?= [Acme] <ann@example.com>',
    '=?utf-8?q?Ann_=F0=9F=8E=89?= [Acme] <ann@example.com>',
  ])('accepts the ordinary From header %j', async (from) => {
    const { reply } = await ask()
    expect(await reply({ from, verifiedDomain: 'example.com' })).toMatchObject({ success: true })
  })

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

  it('refuses a verified person who was not asked, and accepts a named delegate', async () => {
    const delegate = { from: 'bob@example.com', verifiedDomain: 'example.com' }
    const only = await ask()
    expect((await only.reply(delegate)).error).toMatch(/not from the person who was asked/)
    const both = await ask({ responders: ['ann@example.com', 'bob@example.com'] })
    expect((await both.reply(delegate)).success).toBe(true)
  })
})

describe('parseApprovalReply', () => {
  const parse = (text: string, verifiedDomain?: unknown) =>
    parseApprovalReply({
      from: 'ann@example.com',
      to: '',
      subject: 'Request ID: apr_1',
      text,
      ...(verifiedDomain !== undefined && { verifiedDomain: verifiedDomain as string }),
      headers: { 'Authentication-Results': 'mx.example.com; dmarc=pass header.from=example.com' },
    })

  it.each(unverified)('gives no decision when given %s', (_name, verifiedDomain) => {
    for (const text of ['APPROVED', 'REJECTED']) {
      const reply = parse(text, verifiedDomain)
      expect(reply).toMatchObject({
        isApprovalResponse: false,
        senderVerified: false,
        requestId: 'apr_1',
        rawContent: text,
      })
      expect(reply).not.toHaveProperty('approved')
      expect(isApproved(reply) || isRejected(reply)).toBe(false)
      expect(() => email.toApprovalResult(reply)).toThrow(/verifiedDomain/)
    }
  })

  it('takes a reply that does not say whether it was verified as unverified', () => {
    // Such as one that an earlier release parsed and the host stored
    const stored = { isApprovalResponse: true, approved: true, from: 'ann@example.com' }
    expect(isApproved(stored)).toBe(false)
    expect(isRejected({ ...stored, approved: false })).toBe(false)
    expect(() => email.toApprovalResult(stored)).toThrow(/verifiedDomain/)
  })

  it('gives the decision of a verified sender', () => {
    const reply = parse('APPROVED', 'example.com')
    expect(reply).toMatchObject({ approved: true, senderVerified: true })
    expect(email.toApprovalResult(reply).approved).toBe(true)
    // The host can tell an unclear reply from an unverified one
    expect(parse('Maybe', 'example.com')).toMatchObject({
      isApprovalResponse: false,
      senderVerified: true,
    })
  })
})
