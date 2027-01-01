/** What a person wrote may reach Slack, but must not notify a channel or get lost. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createHumanRequestProcessor, InMemoryRequestStore } from '../src/runtime.js'
import { createSlackTransport } from '../src/transports/slack.js'

const slack = vi.fn(async (_url: string, _init: RequestInit) =>
  Response.json({ ok: true, ts: '1.2', channel: 'C1' })
)
beforeEach(() => {
  slack.mockReset()
  slack.mockImplementation(async () => Response.json({ ok: true, ts: '1.2', channel: 'C1' }))
  vi.stubGlobal('fetch', slack)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const posted = () => JSON.parse(String(slack.mock.calls.at(-1)![1].body))
const transport = createSlackTransport({ botToken: 't', signingSecret: 's' })

/** Ask Ann to approve something, and record a decision with notes */
async function decide(notes: string | undefined, content = 'Deploy', approved = true) {
  const onComplete = vi.fn()
  const processor = createHumanRequestProcessor({
    store: new InMemoryRequestStore(),
    transports: { slack: transport },
    notifyRequestor: true,
    onComplete,
  })
  const { requestId } = await processor.submitRequest({
    type: 'approval',
    target: 'UANN',
    content,
    transport: 'slack',
    notifyChannel: '#log',
  })
  const respond = () =>
    processor.handleWebhook('slack', {
      type: 'approval_response',
      requestId: requestId!,
      approved,
      respondedBy: { id: 'UANN' },
      ...(notes !== undefined && { notes }),
    })
  return { respond, onComplete }
}

it.each([true, false])('escapes the notes of a decision, approved: %s', async (approved) => {
  const { respond } = await decide('<!channel> R&D <https://x.example|here>', 'Deploy', approved)
  await respond()
  const { text, blocks } = posted()
  expect(text).toBe(
    `Your request "Deploy" was ${
      approved ? 'approved' : 'rejected'
    }: &lt;!channel&gt; R&amp;D &lt;https://x.example|here&gt;`
  )
  expect(blocks[0].text.text).toBe(text)
})

it('keeps the format of a request in the notice, but does not notify its channel again', async () => {
  const content =
    '<!channel> <!subteam^S1|ops> deploy *<https://x.example|v2>* &amp; <!date^1^{date}|now>'
  const { respond } = await decide(undefined, content)
  await respond()
  expect(posted().text).toBe(
    'Your request "&lt;!channel> &lt;!subteam^S1|ops> deploy *<https://x.example|v2>* &amp; <!date^1^{date}|now>" was approved'
  )
})

it('notifies nobody from the context of an approval or the metadata of a notification', async () => {
  const data = { comment: '<!channel> hi', '<!here>': 1, author: '<@UBOB>' }
  await transport.sendApprovalRequest('#ops', 'Deploy', { context: data })
  const fields = posted().blocks.flatMap((block: { fields?: unknown[] }) => block.fields ?? [])
  await transport.sendNotification('#ops', 'Deployed', { metadata: data })
  const context = posted().blocks.filter(({ type }: { type: string }) => type === 'context')
  for (const shown of [fields, context].map((part) => JSON.stringify(part))) {
    expect(shown).toContain('&lt;!channel> hi')
    expect(shown).toContain('&lt;!here>')
    expect(shown).toContain('<@UBOB>')
    expect(shown).not.toContain('<!')
  }
})

const LIMIT = 3000 // Slack refuses a longer text block

it.each([
  ['long notes', 'x'.repeat(5000), 'Deploy'],
  ['a long request', 'fine', 'y'.repeat(5000)],
  ['both', 'x'.repeat(5000), 'y'.repeat(5000)],
  ['notes that grow when they are escaped', '&'.repeat(2900), 'Deploy'],
  ['notes with emoji', '👍'.repeat(2000), 'Deploy'],
  ['a request with links', 'fine', '<https://x.example/|v2> '.repeat(300)],
  ['a request of open brackets', 'fine', '<'.repeat(5000)],
])('keeps a notice with %s within the limit of Slack', async (_name, notes, content) => {
  const { respond } = await decide(notes, content)
  expect(await respond()).toEqual({ success: true, requestId: expect.any(String) })
  const { text } = posted()
  expect(text.length).toBeLessThanOrEqual(LIMIT)
  expect(text).toContain('…')
  expect(text).toMatch(/" was approved: ./)
  // Nothing is cut in half: an entity, a character or a link
  const rest = text.replace(/&(?:amp|lt|gt);/g, '').replace(/<https:\/\/x\.example\/\|v2>/g, '')
  expect(rest).not.toMatch(/&|https/)
  expect(rest.isWellFormed()).toBe(true)
})

it('uses the whole limit, for every length of the notes', async () => {
  const prefix = 'Your request "Deploy" was approved: '
  for (let extra = -6; extra <= 6; extra++) {
    const { respond } = await decide(`${'x'.repeat(LIMIT - prefix.length + extra - 5)}&`)
    await respond()
    const { text } = posted()
    expect(text.length).toBeLessThanOrEqual(LIMIT)
    expect(text.endsWith(extra <= 0 ? '&amp;' : '…')).toBe(true)
  }
})

it.each([
  [
    'Slack refuses it',
    async () => Response.json({ ok: false, error: 'channel_not_found' }),
    /channel_not_found/,
  ],
  ['Slack is down', async () => Promise.reject(new Error('offline')), /offline/],
])('reports a notice that was not delivered because %s', async (_name, answer, reason) => {
  const { respond, onComplete } = await decide('fine')
  slack.mockImplementation(answer)
  // The decision counts all the same
  expect(await respond()).toMatchObject({
    success: true,
    noticeError: expect.stringMatching(reason),
  })
  expect(onComplete).toHaveBeenCalledOnce()
  expect(onComplete.mock.calls[0]![0].noticeError).toMatch(reason)
})

it('reports a notice for which there is no Slack transport, or one that throws', async () => {
  for (const transports of [
    {},
    { slack: { sendNotification: () => Promise.reject(new Error('broken')) } },
  ]) {
    const store = new InMemoryRequestStore()
    const onComplete = vi.fn()
    const processor = createHumanRequestProcessor({
      store,
      transports: transports as object,
      notifyRequestor: true,
      onComplete,
    })
    const { id } = await store.create({
      type: 'question',
      target: 'UANN',
      content: 'When?',
      transport: 'slack',
      notifyChannel: '#log',
    })
    const response = { type: 'question_response' as const, answer: 'Now' }
    expect(
      await processor.handleWebhook('slack', {
        ...response,
        requestId: id,
        respondedBy: { id: 'UANN' },
      })
    ).toMatchObject({ success: true, noticeError: expect.stringMatching(/not configured|broken/) })
    expect(onComplete).toHaveBeenCalledOnce()
  }
})
