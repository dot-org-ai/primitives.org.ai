/** `via` names the only channels that a question or an approval may use. */
import { describe, expect, it } from 'vitest'
import * as actions from '../src/actions.js'
import { approve } from '../src/approve.js'
import { ask } from '../src/ask.js'
import type { ContactChannel, Worker } from '../src/types.js'

const ann: Worker = {
  id: 'ann',
  name: 'Ann',
  type: 'human',
  status: 'available',
  contacts: { slack: '@ann', email: 'ann@example.com' },
}

/** Transports that take a message, or fail with a text */
function host(outcomes: Record<string, true | string>) {
  const sent: Array<{ by: string; requestId: unknown }> = []
  const transports = new Map(
    Object.entries(outcomes).map(([name, outcome]) => [
      name,
      async (payload: { metadata?: Record<string, unknown> }) => {
        sent.push({ by: name, requestId: payload.metadata?.['requestId'] })
        if (outcome === true) return { success: true, transport: name }
        throw new Error(outcome)
      },
    ])
  ) as never
  return { sent, transports }
}

type Options = { via?: ContactChannel | ContactChannel[]; transports: never }
describe.each([
  ['ask', (options: Options) => ask(ann, 'When?', options)],
  ['approve', (options: Options) => approve('Deploy', ann, options)],
  ['$.ask', (options: Options) => actions.ask(ann, 'When?', options)],
  ['$.approve', (options: Options) => actions.approve('Deploy', ann, options)],
])('%s', (_name, request) => {
  it.each<[string, ContactChannel | ContactChannel[]]>([
    ['one channel', 'sms'],
    ['a list', ['sms', 'teams']],
    ['an empty list', []],
  ])('never uses another channel than %s in via', async (_case, via) => {
    const { sent, transports } = host({ slack: true, email: true, sms: true })
    await expect(request({ via, transports })).rejects.toThrow(/channel/)
    expect(sent).toEqual([])
  })

  it.each<[string, Record<string, true | string>, ContactChannel[]]>([
    ['has no contact', { sms: true, email: true, slack: true }, ['sms', 'email']],
    ['has no transport', { email: true }, ['slack', 'email']],
    ['fails', { slack: 'down', email: true }, ['slack', 'email']],
  ])('tries the next entry of via when one %s', async (_case, outcomes, via) => {
    const { sent, transports } = host(outcomes)
    const result = await request({ via, transports })
    expect(result).toMatchObject({ via: 'email', pending: { sent: true } })
    // The same ID everywhere, because a channel that failed may still have delivered it
    expect(new Set(sent.map(({ requestId }) => requestId))).toEqual(
      new Set([result.pending?.requestId])
    )
  })

  it('throws when every entry of via fails, with every reason', async () => {
    const { transports } = host({ slack: 'slack is down', email: 'mailbox full' })
    await expect(request({ via: ['slack', 'email'], transports })).rejects.toThrow(
      /slack is down.*mailbox full/
    )
  })
})

it.each([
  ['ask', (options: Options) => ask(ann, 'When?', options), 'to ask'],
  ['approve', (options: Options) => approve('Deploy', ann, options), 'to get an approval'],
])('%s() says why it cannot use any channel', async (_name, request, purpose) => {
  const { transports } = host({ email: 'mailbox full' })
  const failure = (via: ContactChannel[]) =>
    request({ via, transports }).then(
      () => 'no error',
      (error: Error) => error.message
    )
  expect(await failure([])).toBe(`No valid channel available ${purpose}: via is an empty list`)
  expect(await failure(['sms', 'teams'])).toBe(
    `No valid channel available ${purpose}: there is no contact for sms; there is no contact for teams`
  )
  expect(await failure(['sms', 'slack', 'email'])).toMatch(
    /^there is no contact for sms; no transport is registered for slack; .*mailbox full$/
  )
})

it('names every channel when $.ask can use none', async () => {
  const { transports } = host({})
  const options = { via: ['sms', 'slack', 'email'] as ContactChannel[], transports }
  await expect(actions.ask(ann, 'When?', options)).rejects.toThrow(
    "Cannot ask 'ann': there is no contact for sms; no transport is registered for slack; no transport is registered for email. Nothing was sent."
  )
})

it('names the verb when $.approve cannot reach somebody', async () => {
  const { transports } = host({})
  await expect(actions.approve('Deploy', ann, { via: 'slack', transports })).rejects.toThrow(
    "Cannot get approval from 'ann': no transport is registered for slack. Nothing was sent."
  )
})
