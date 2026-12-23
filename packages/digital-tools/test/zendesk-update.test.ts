import { afterEach, beforeEach, expect, it, vi } from 'vitest'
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
