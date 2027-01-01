/** One process serves two customers, each with an own email and Slack account. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { approve, ask, notify, type Worker } from '../../src/index.js'
import { createEmailTransport } from '../../src/transports/email.js'
import { createSlackTransport, registerSlackTransport } from '../../src/transports/slack.js'
import {
  getTransportHandler,
  hasTransport,
  listTransports,
  registerTransport,
  sendToMultipleTransports,
  sendViaTransport,
  type MessagePayload,
  type Transport,
  type TransportHandler,
  type TransportRegistry,
} from '../../src/transports.js'

/** A registry that records what goes out through it */
function account(...transports: Transport[]) {
  const sent: MessagePayload[] = []
  const registry: TransportRegistry = new Map()
  for (const transport of transports) {
    registry.set(transport, async (payload) => {
      sent.push(payload)
      return { success: true, transport }
    })
  }
  return { sent, registry }
}

const person: Worker = {
  id: 'ann',
  name: 'Ann',
  type: 'human',
  status: 'available',
  contacts: { email: 'ann@example.com' },
}

const body = 'Private to A'
type Send = (options: { transports?: TransportRegistry }) => Promise<unknown>
const senders: [string, number, Send][] = [
  ['notify', 1, (options) => notify(person, body, options)],
  ['notify.alert', 1, (options) => notify.alert(person, body, { ...options, via: 'email' })],
  ['notify.info', 1, (options) => notify.info(person, body, options)],
  ['notify.rich', 1, (options) => notify.rich(person, 'Title', body, options)],
  ['notify.batch', 1, (options) => notify.batch([{ target: person, message: body, options }])],
  ['ask', 1, (options) => ask(person, body, options)],
  ['ask.batch', 2, (options) => ask.batch(person, [body, body], options)],
  ['ask.clarify', 1, (options) => ask.clarify(person, body, options)],
  ['ask.yesNo', 1, (options) => ask.yesNo(person, body, options)],
  ['ask.choose', 1, (options) => ask.choose(person, body, ['a', 'b'], options)],
  ['approve', 1, (options) => approve(body, person, options)],
  ['approve.withContext', 1, (options) => approve.withContext(body, person, {}, options)],
  ['approve.batch', 2, (options) => approve.batch([body, body], person, options)],
  [
    'approve.withDeadline',
    1,
    (options) => approve.withDeadline(body, person, new Date(Date.now() + 1000), options),
  ],
  ['approve.any', 1, (options) => approve.any(body, [person], options)],
  ['approve.all', 1, (options) => approve.all(body, [person], options)],
]

describe('a set of transports for one customer', () => {
  const shared = account('email')
  beforeEach(() => {
    shared.sent.length = 0
    // Another customer registered last in this process
    registerTransport('email', shared.registry.get('email')!)
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it.each(senders)('%s sends only through the given set', async (_name, count, send) => {
    const a = account('email')
    await send({ transports: a.registry })
    expect(a.sent).toHaveLength(count)
    expect(a.sent[0]!.body).toContain(body)
    expect(shared.sent).toEqual([])
  })

  it.each(senders)('%s never falls back to the shared registry', async (_name, _count, send) => {
    await send({ transports: new Map() })
    expect(shared.sent).toEqual([])
  })

  it.each(senders)('%s refuses a set that is undefined', async (_name, _count, send) => {
    const customers = new Map<string, TransportRegistry>()
    const attempt = send({ transports: customers.get('unknown') as TransportRegistry })
    await expect(attempt).rejects.toThrow('transports option')
    expect(shared.sent).toEqual([])
  })

  it.each(senders)('%s uses the shared registry without a set', async (_name, count, send) => {
    await send({})
    expect(shared.sent).toHaveLength(count)
  })

  it('does not pass the set to a handler or a dispatcher', async () => {
    const a = account('email')
    await ask(person, body, { transports: a.registry, context: { ticket: 1 } })
    expect(JSON.stringify(a.sent)).not.toContain('transports')
  })
})

describe('the registry functions', () => {
  it('work on the given registry instead of the shared one', async () => {
    const { registry, sent } = account()
    const handler: TransportHandler = async (payload) => {
      sent.push(payload)
      return { success: true, transport: 'telegram' }
    }
    registerTransport('telegram', handler, registry)
    expect(listTransports(registry)).toEqual(['telegram'])
    expect(hasTransport('telegram', registry)).toBe(true)
    expect(getTransportHandler('telegram', registry)).toBe(handler)
    expect(hasTransport('telegram')).toBe(false)

    const payload: MessagePayload = { to: 'x', body, type: 'notification' }
    expect(await sendViaTransport('telegram', payload)).toMatchObject({ success: false })
    expect(await sendViaTransport('telegram', payload, undefined, registry)).toMatchObject({
      success: true,
    })
    await sendToMultipleTransports(['telegram'], payload, undefined, registry)
    expect(sent).toHaveLength(2)
  })

  it('refuse a registry that is undefined, and use the shared one only when it is left out', async () => {
    const shared = account('email')
    const handler = shared.registry.get('email')!
    registerTransport('email', handler)
    const unknown = new Map<string, TransportRegistry>().get('unknown') as TransportRegistry
    const payload: MessagePayload = { to: 'x', body, type: 'notification' }
    const email = createEmailTransport({ from: 'a@example.com', apiKey: 'test' })
    const slack = { botToken: 'xoxb-test', signingSecret: 'test' }

    const calls: [string, () => unknown][] = [
      ['registerTransport', () => registerTransport('email', vi.fn(), unknown)],
      ['getTransportHandler', () => getTransportHandler('email', unknown)],
      ['hasTransport', () => hasTransport('email', unknown)],
      ['listTransports', () => listTransports(unknown)],
      ['sendViaTransport', () => sendViaTransport('email', payload, undefined, unknown)],
      [
        'sendToMultipleTransports',
        () => sendToMultipleTransports(['email'], payload, undefined, unknown),
      ],
      ['email.register', () => email.register(unknown)],
      ['slack.register', () => createSlackTransport(slack).register(unknown)],
      ['registerSlackTransport', () => registerSlackTransport(slack, unknown)],
    ]
    for (const [name, call] of calls) {
      await expect((async () => call())(), name).rejects.toThrow('registry')
    }
    expect(shared.sent).toEqual([])
    expect(getTransportHandler('email')).toBe(handler)
    expect(hasTransport('slack')).toBe(false)
    await sendToMultipleTransports(['email'], payload)
    expect(shared.sent).toHaveLength(1)
  })

  it('register an email and a Slack transport for one customer', () => {
    const registry: TransportRegistry = new Map()
    createEmailTransport({ from: 'a@example.com', apiKey: 'test' }).register(registry)
    createSlackTransport({ botToken: 'xoxb-test', signingSecret: 'test' }).register(registry)
    expect(listTransports(registry)).toEqual(['email', 'slack'])
    expect(hasTransport('slack')).toBe(false)
  })
})
