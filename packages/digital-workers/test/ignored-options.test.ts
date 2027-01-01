/** Options which were accepted and had no effect */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as AiFunctions from 'ai-functions/generate'
import { generateObject, generateText } from 'ai-functions/generate'
import { createMessageBus, fanIn } from '../src/agent-comms.js'
import { generate } from '../src/generate.js'
import {
  createEmailTransport,
  createEmailTransportWithProvider,
  createResendProvider,
  type EmailMessage,
  type EmailTransportConfig,
} from '../src/transports/email.js'

vi.mock('ai-functions/generate', async (importOriginal) => ({
  ...(await importOriginal<typeof AiFunctions>()),
  generateObject: vi.fn(async () => ({ object: { code: 'x', language: 'y', explanation: 'z' } })),
  generateText: vi.fn(async () => ({ text: 'x' })),
}))
beforeEach(() => void vi.clearAllMocks())
afterEach(() => void vi.unstubAllGlobals())

it('fanIn() waits no longer than its timeout', async () => {
  const options = { collector: 'c', sources: ['a', 'b'], timeout: 5 }
  const run = fanIn(createMessageBus(), {
    ...options,
    onSourceMessage: (id) => (id === 'a' ? Promise.resolve(id) : new Promise<string>(() => {})),
  })
  await expect(run).rejects.toThrow('Fan-in timeout')
})

describe('generate()', () => {
  it('passes the limits to the model', async () => {
    const limits = { maxTokens: 5, temperature: 0 }
    await generate('p', limits)
    await generate('p', { ...limits, type: 'code' })
    await generate('p', { ...limits, type: 'structured', schema: { a: 'A' } })
    expect(generateText).toHaveBeenCalledWith(expect.objectContaining(limits))
    expect(generateObject).toHaveBeenCalledTimes(2)
    for (const [options] of vi.mocked(generateObject).mock.calls) {
      expect(options).toMatchObject(limits)
    }
  })

  it('asks for code in the given language', async () => {
    await generate('p', { type: 'code', language: 'Rust' })
    const [options] = vi.mocked(generateObject).mock.calls[0]!
    expect(options.system).toContain('Write it in Rust.')
  })
})

describe('email', () => {
  it('does not send with Resend if another provider is asked for', () => {
    const config = { from: 'a@example.com', apiKey: 'test', provider: 'sendgrid' }
    expect(() => createEmailTransport(config as unknown as EmailTransportConfig)).toThrow(
      'Email provider "sendgrid" is not built in'
    )
  })

  it('has the primary color', async () => {
    const send = vi.fn(async (_message: EmailMessage) => ({ success: true }))
    const config = { from: 'a@example.com', templates: { primaryColor: '#123456' } }
    const email = createEmailTransportWithProvider({ name: 'test', send }, config)
    await email.sendNotification({ to: 'b@example.com', message: 'x' })
    expect(send.mock.calls[0]![0].html).toContain('background: #123456;')
    expect(send.mock.calls[0]![0].html).not.toContain('#0066cc')
  })

  it('refuses a color that could end the style sheet', () => {
    const provider = { name: 'test', send: vi.fn() }
    for (const primaryColor of [
      'red}</style><img src=x>',
      'red;',
      'red}',
      '{',
      '>',
      'URL( //x.test/a.png)',
      'u\\72l(//x.test)',
      'image-set("//x.test/a.png" 1x)',
    ]) {
      const config = { from: 'a@example.com', templates: { primaryColor } }
      expect(() => createEmailTransportWithProvider(provider, config)).toThrow('primaryColor')
    }
    for (const primaryColor of ['red', 'rgb(1 2 3 / 50%)', 'var(--brand, #fff)']) {
      const config = { from: 'a@example.com', templates: { primaryColor } }
      expect(() => createEmailTransportWithProvider(provider, config)).not.toThrow()
    }
  })

  it('has the footer as text', async () => {
    const send = vi.fn(async (_message: EmailMessage) => ({ success: true }))
    const templates = { footerText: 'Bell & Co <img src=x>' }
    const email = createEmailTransportWithProvider(
      { name: 'test', send },
      { from: 'a@example.com', templates }
    )
    const to = 'b@example.com'
    await email.sendNotification({ to, message: 'x' })
    await email.sendApprovalRequest({ to, request: 'x', requestId: '1' })
    for (const [{ html, text }] of send.mock.calls) {
      expect(html).toContain('<p>Bell &amp; Co &lt;img src=x&gt;</p>')
      expect(text).toContain(templates.footerText)
    }
  })

  it('Resend gets the attachments', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ id: '1' }))
    vi.stubGlobal('fetch', fetch)
    await createResendProvider({ apiKey: 'test' }).send({
      to: 'b@example.com',
      from: 'a@example.com',
      subject: 'x',
      attachments: [
        { filename: 'a.txt', content: 'YQ==', contentType: 'text/plain' },
        { filename: 'b.bin', content: new Uint8Array([255, 0]).buffer },
      ],
    })
    expect(JSON.parse(String(fetch.mock.calls[0]![1].body)).attachments).toEqual([
      { filename: 'a.txt', content: 'YQ==', content_type: 'text/plain' },
      { filename: 'b.bin', content: '/wA=' },
    ])
  })
})
