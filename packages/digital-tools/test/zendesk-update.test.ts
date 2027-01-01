import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createZendeskProvider } from '../src/providers/support/zendesk.js'

const send = vi.fn(async (_url: string, _init: RequestInit) =>
  Response.json({ ticket: { id: 1, subject: 'new', tags: [], requester_id: 2, assignee_id: 3 } })
)
beforeEach(() => {
  send.mockClear()
  vi.stubGlobal('fetch', send)
})
afterEach(() => vi.unstubAllGlobals())

async function zendesk() {
  const config = { subdomain: 'acme', apiKey: 'test-key', email: 'a@example.com' }
  const provider = createZendeskProvider(config)
  await provider.initialize(config)
  return provider
}

it('does not send a new description to the customer as a comment', async () => {
  const provider = await zendesk()
  await expect(
    provider.updateTicket('1', { subject: 'new', description: 'internal' })
  ).rejects.toThrow('Use addTicketComment()')
  expect(send).not.toHaveBeenCalled()
})

it('updates the other fields', async () => {
  await (await zendesk()).updateTicket('1', { subject: 'new' })
  expect(JSON.parse(send.mock.lastCall![1].body as string)).toEqual({ ticket: { subject: 'new' } })
})

// https://developer.zendesk.com/documentation/ticketing/managing-tickets/creating-and-updating-tickets/
describe('custom fields', () => {
  const list = [
    { id: 34, value: 'x' },
    { id: 25356371, value: ['a', 'b'] },
  ]
  const sent = () => JSON.parse(send.mock.lastCall![1].body as string).ticket.custom_fields

  it.each<[string, Record<string, unknown>]>([
    ['fields by ID', { '34': 'x', '25356371': ['a', 'b'] }],
    ['the list of Zendesk itself', list as never],
  ])('are sent as a list for %s', async (_, customFields) => {
    const provider = await zendesk()
    await provider.updateTicket('1', { customFields })
    expect(sent()).toEqual(list)
    await provider.createTicket({ subject: 's', description: 'd', customFields })
    expect(sent()).toEqual(list)
  })

  it('are refused with a name instead of an ID', async () => {
    const provider = await zendesk()
    const customFields = { color: 'red' }
    const message = 'Zendesk identifies a custom field by its numeric ID, not "color"'
    await expect(provider.updateTicket('1', { customFields })).rejects.toThrow(message)
    await expect(
      provider.createTicket({ subject: 's', description: 'd', customFields })
    ).rejects.toThrow(message)
    expect(send).not.toHaveBeenCalled()
  })
})

// Zendesk ends all API tokens on April 30, 2027
it('takes an access token of OAuth in place of an API token', async () => {
  const provider = createZendeskProvider({})
  await provider.initialize({ subdomain: 'acme', accessToken: 'oauth-test' })
  await provider.updateTicket('1', { subject: 'new' })
  expect(send.mock.lastCall![1].headers).toMatchObject({ Authorization: 'Bearer oauth-test' })
  await (await zendesk()).updateTicket('1', { subject: 'new' })
  const basic = `Basic ${btoa('a@example.com/token:test-key')}`
  expect(send.mock.lastCall![1].headers).toMatchObject({ Authorization: basic })
  await expect(provider.initialize({ subdomain: 'acme', apiKey: 'k' })).rejects.toThrow('email')
})
