/** `timeout` also limits a transport or a worker that never answers. */
import { expect, it } from 'vitest'
import { approve } from '../src/approve.js'
import { ask } from '../src/ask.js'
import { doTask } from '../src/do.js'
import type { Worker } from '../src/types.js'

const ann: Worker = {
  id: 'ann',
  name: 'Ann',
  type: 'human',
  status: 'available',
  contacts: { slack: '@ann', email: 'ann@example.com' },
}
const never = () => new Promise<never>(() => {})
const transports = new Map([
  ['slack', never],
  ['email', async () => ({ success: true, transport: 'email' })],
]) as never
const options = { transports, timeout: 20 }

it.each([
  ['ask', (via: 'slack' | ['slack', 'email']) => ask(ann, 'When?', { ...options, via })],
  ['approve', (via: 'slack' | ['slack', 'email']) => approve('Deploy', ann, { ...options, via })],
])('%s() stops waiting for a transport that hangs', async (_name, request) => {
  await expect(request('slack')).rejects.toThrow(/slack.*20 ms.*may still arrive/)
  expect(await request(['slack', 'email'])).toMatchObject({ via: 'email', pending: { sent: true } })
})

it('approve.withDeadline() still says that the deadline has passed', async () => {
  const request = approve.withDeadline('Deploy', ann, new Date(Date.now() + 30), {
    transports,
    via: 'slack',
  })
  await expect(request).rejects.toMatchObject({ name: 'TimeoutError' })
})

it('doTask() stops waiting for a worker that hangs', async () => {
  const worker = { ...ann, dispatch: { ask: never, do: never } }
  expect(await doTask(worker, 'Clean up', { timeout: 20 })).toMatchObject({
    success: false,
    error: expect.stringMatching(/20 ms.*may still/),
  })
})
