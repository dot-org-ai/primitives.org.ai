/** What an application throws goes to the console without its fields, which can hold secrets. */
import { afterEach, expect, it, vi } from 'vitest'
import { inspect } from 'node:util'
import { FallbackChain, Human, chatSdkAdapter, personAsWorker } from '../src/index.js'

afterEach(() => {
  vi.restoreAllMocks()
})

const config = { headers: { authorization: 's3cret' } }
const thrown: Array<[string, unknown]> = [
  ['an error', Object.assign(new Error('offline'), { config })],
  ['an object', { message: 'offline', config }],
]

const bot = (post: () => Promise<unknown>) => {
  const thread = { id: 't', channelId: 'c', post }
  const receivers: Array<(from: object, message: object) => unknown> = []
  return {
    receivers,
    thread: () => thread,
    openDM: async () => thread,
    onSubscribedMessage: (receive: (from: object, message: object) => unknown) => {
      receivers.push(receive)
    },
  }
}
const adapterFor = (fake: object) => chatSdkAdapter({ bot: fake } as never)
const worker = { id: 'w', contacts: { slack: { user: 'U' } } } as never
const task = { id: 'k', title: 'Pay' } as never
const person = { id: 'p', name: 'P' } as never
const resolve = async () => 'answer'
const failing = (error: unknown) =>
  ({ channelAdapter: { kind: 'web', deliver: () => Promise.reject(error) }, resolve } as never)

/** Each place that logs what the application threw */
const places: Array<[string, (error: unknown) => Promise<unknown>]> = [
  [
    'a channel adapter of ask',
    (error) => personAsWorker(person, failing(error)).dispatch!.ask({ question: 'q' }),
  ],
  [
    'a channel adapter of do',
    (error) => personAsWorker(person, failing(error)).dispatch!.do!({ task: 't' } as never),
  ],
  [
    'notifyHandler',
    (error) =>
      personAsWorker(person, {
        resolve,
        notifyHandler: () => Promise.reject(error),
      }).dispatch!.notify!({ message: 'm' }),
  ],
  [
    'canHandle',
    async (error) => {
      const canHandle = () => {
        throw error
      }
      const chain = new FallbackChain()
      chain.addHandler({ id: 'a', assignee: 'a', canHandle, timeout: 20, priority: 1 } as never)
      const ask = async () => 'yes'
      await chain.executeWithFallback({ requestId: 'r', context: {}, ask } as never).catch(() => {})
    },
  ],
  [
    'onRequest',
    (error) =>
      Human({ onRequest: () => Promise.reject(error) })
        .ask({ title: 'Pay', assignee: 'a', question: 'When?', timeout: 5 })
        .catch(() => {}),
  ],
  [
    'a listener for replies',
    async (error) => {
      const fake = bot(async () => {})
      adapterFor(fake).receive(() => Promise.reject(error))
      await vi.waitFor(() => expect(fake.receivers).toHaveLength(1), 10_000)
      await fake.receivers[0]!({ id: 't', channelId: 'c' }, { text: 'hi' })
    },
  ],
  [
    'the note about a cancelled task',
    async (error) => {
      const post = vi.fn(async (): Promise<void> => {})
      const sent = await adapterFor(bot(post)).dispatch(task, worker)
      post.mockRejectedValue(error)
      sent.unsubscribe()
    },
  ],
  [
    'the start of a chat bot',
    async (error) => void adapterFor(() => Promise.reject(error)).receive(() => {}),
  ],
]
const cases = places.flatMap(([place, run]) =>
  thrown.map(([what, error]) => [place, what, run, error] as const)
)

it.each(cases)('%s that throws %s', async (_place, _what, run, error) => {
  const log = vi.fn()
  vi.spyOn(console, 'error').mockImplementation(log)
  vi.spyOn(console, 'warn').mockImplementation(log)
  await run(error)
  await vi.waitFor(() => expect(log).toHaveBeenCalled(), 10_000)
  const text = inspect(log.mock.calls, { depth: 10 })
  expect(text).toContain('offline')
  expect(text).not.toContain('s3cret')
})
