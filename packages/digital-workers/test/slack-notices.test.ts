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
