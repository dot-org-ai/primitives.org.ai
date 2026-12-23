/** A worker with its own dispatcher learns which channels the caller asked for. */
import { expect, it, vi } from 'vitest'
import { approve } from '../src/approve.js'
import { ask } from '../src/ask.js'
import { notify } from '../src/notify.js'
import type { Worker } from '../src/types.js'

it.each([undefined, 'sms', ['sms', 'email']] as const)('passes on via: %j', async (channels) => {
  const dispatch = {
    ask: vi.fn(async <T>() => ({ answer: 'yes' as T })),
    approve: vi.fn(async () => ({ approved: true })),
    notify: vi.fn(async () => ({ sent: true })),
  }
  const ann: Worker = {
    id: 'ann',
    name: 'Ann',
    type: 'human',
    status: 'available',
    contacts: {},
    dispatch,
  }
  const via = typeof channels === 'object' ? [...channels] : channels
  const options = via === undefined ? {} : { via }
  await ask(ann, 'Ready?', options)
  await approve('Deploy', ann, options)
  await notify(ann, 'Done', options)
  for (const verb of [dispatch.ask, dispatch.approve, dispatch.notify]) {
    expect(verb).toHaveBeenCalledOnce()
    const [input] = verb.mock.calls[0] as unknown as [object]
    if (via === undefined) expect(input).not.toHaveProperty('via')
    else expect(input).toHaveProperty('via', via)
  }
})
