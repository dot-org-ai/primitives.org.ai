/** `notify()` keeps to the options that it accepts. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { notify } from '../src/notify.js'
import type { TransportHandler, TransportRegistry } from '../src/transports.js'
import type { Worker, WorkerDispatcher } from '../src/types.js'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const ann: Worker = {
  id: 'ann',
  name: 'Ann',
  type: 'human',
  status: 'available',
  contacts: { slack: 'UANN', email: 'ann@example.com', sms: '+15550100', phone: '+15550101' },
}
const works: TransportHandler = async () => ({ success: true, transport: 'email' })
const fails: TransportHandler = async () => ({
  success: false,
  transport: 'slack',
  error: 'offline',
})
const hangs: TransportHandler = () => new Promise(() => {})

/** Transports for Slack, email and SMS, but not for the phone */
function setup(slack: TransportHandler, email: TransportHandler = works) {
  const transports: TransportRegistry = new Map()
  const handlers = { slack: vi.fn(slack), email: vi.fn(email), sms: vi.fn(works) }
  for (const name of ['slack', 'email', 'sms'] as const) transports.set(name, handlers[name])
  return { transports, ...handlers }
}

it('tries the other channels one by one with fallback, until one works', async () => {
  const { transports, email, sms } = setup(fails, fails)
  const result = await notify(ann, 'Down', { via: 'slack', fallback: true, transports })
  expect(result).toMatchObject({
    sent: true,
    via: ['slack', 'email', 'sms'],
    delivery: [{ status: 'failed' }, { status: 'failed' }, { channel: 'sms', status: 'sent' }],
  })
  expect(email).toHaveBeenCalledOnce()
  expect(sms).toHaveBeenCalledOnce()
})

it('uses no other channel without fallback, or when the chosen one works', async () => {
  const broken = setup(fails)
  const lost = await notify(ann, 'Down', { via: 'slack', transports: broken.transports })
  expect(lost).toMatchObject({ sent: false, via: ['slack'] })
  expect(broken.email).not.toHaveBeenCalled()

  const { transports, email } = setup(works)
  const sent = await notify(ann, 'Down', { via: 'slack', fallback: true, transports })
  expect(sent).toMatchObject({ sent: true, via: ['slack'] })
  expect(email).not.toHaveBeenCalled()
})

it('falls back when the worker does not have the chosen channel', async () => {
  const { transports } = setup(works)
  const options = { via: 'teams', transports } as const
  expect(await notify(ann, 'Down', options)).toMatchObject({ sent: false, via: [] })
  const result = await notify(ann, 'Down', { ...options, fallback: true })
  expect(result).toMatchObject({ sent: true, via: ['slack'] })
})

it('does not count a fallback channel without a transport as sent', async () => {
  const { transports } = setup(fails)
  const bob: Worker = { ...ann, contacts: { slack: 'UBOB', phone: '+15550102' } }
  const result = await notify(bob, 'Down', { via: 'slack', fallback: true, transports })
  expect(result).toMatchObject({ sent: false, via: ['slack'] })
})

it('gives each channel the timeout, and then falls back', async () => {
  const { transports } = setup(hangs)
  const pending = notify(ann, 'Down', { via: 'slack', timeout: 5000, fallback: true, transports })
  await vi.advanceTimersByTimeAsync(5000)
  expect(await pending).toMatchObject({
    sent: true,
    delivery: [
      { channel: 'slack', status: 'failed', error: expect.stringMatching(/5000 ms.*may still/) },
      { channel: 'email', status: 'sent' },
    ],
  })
})

it('rejects when a dispatcher takes longer than the timeout', async () => {
  const dispatch: WorkerDispatcher = {
    ask: async <T>() => ({ answer: '' as T }),
    notify: () => new Promise(() => {}),
  }
  const pending = notify({ ...ann, dispatch }, 'Down', { timeout: 5000 })
  const check = expect(pending).rejects.toThrow(/5000 ms/)
  await vi.advanceTimersByTimeAsync(5000)
  await check
})

it.each([-1, NaN])('refuses the timeout %s before it sends anything', async (timeout) => {
  const { transports, slack } = setup(works)
  await expect(notify(ann, 'Down', { timeout, transports })).rejects.toThrow(RangeError)
  expect(slack).not.toHaveBeenCalled()
})

it.each([0, Infinity])('waits on with the timeout %s', async (timeout) => {
  const slow: TransportHandler = async (...args) => {
    await new Promise((resolve) => setTimeout(resolve, 3_600_000))
    return works(...args)
  }
  const pending = notify(ann, 'Down', { via: 'slack', timeout, transports: setup(slow).transports })
  await vi.advanceTimersByTimeAsync(3_600_000)
  expect(await pending).toMatchObject({ sent: true })
})

it('sends an urgent message by email to a worker who has no faster channel', async () => {
  const { transports, email } = setup(works)
  const worker = { ...ann, contacts: { email: 'ann@example.com' } }
  const result = await notify.alert(worker, 'Down', { transports })
  expect(result).toMatchObject({ sent: true, via: ['email'] })
  expect(email).toHaveBeenCalledOnce()
})

it('counts a channel without a transport as not sent, and says why', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const transports: TransportRegistry = new Map()
  expect(await notify(ann, 'Down', { via: ['slack', 'sms'], transports })).toMatchObject({
    sent: false,
    via: ['slack', 'sms'],
    delivery: [
      { channel: 'slack', status: 'failed', error: expect.stringMatching(/no transport.*slack/i) },
      { channel: 'sms', status: 'failed', error: expect.stringMatching(/no transport.*sms/i) },
    ],
  })
  log.mockRestore()
})

it('falls back from a channel without a transport to one that works', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const email = vi.fn(works)
  const transports: TransportRegistry = new Map([['email', email]])
  const options = { via: 'slack', fallback: true, transports } as const
  expect(await notify(ann, 'Down', options)).toMatchObject({
    sent: true,
    delivery: [
      { channel: 'slack', status: 'failed' },
      { channel: 'email', status: 'sent' },
    ],
  })
  expect(email).toHaveBeenCalledOnce()
  log.mockRestore()
})
