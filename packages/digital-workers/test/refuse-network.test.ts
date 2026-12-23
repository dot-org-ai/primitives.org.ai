import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { refuseNetwork } from '../../config/testing/refuse-network.js'

const suiteFetch = globalThis.fetch
const SuiteWebSocket = globalThis.WebSocket
const SuiteEventSource = globalThis.EventSource
const realFetch = vi.fn<typeof fetch>()
class LocalWebSocket {
  constructor(readonly url: string) {}
}
// For the constants of the class: without them the test runner drops its own messages
Object.setPrototypeOf(LocalWebSocket, SuiteWebSocket)
class LocalEventSource {
  constructor(readonly url: string) {}
}
let endTest: () => void

beforeEach(() => {
  realFetch.mockReset().mockImplementation(async () => new Response('local'))
  globalThis.fetch = realFetch
  globalThis.WebSocket = LocalWebSocket as never
  globalThis.EventSource = LocalEventSource as never
  refuseNetwork((check) => (endTest = check))
})
afterEach(() => {
  globalThis.fetch = suiteFetch
  globalThis.WebSocket = SuiteWebSocket
  globalThis.EventSource = SuiteEventSource
})

it('fails a test that ignores a refused call, once and without the query', () => {
  void fetch('https://model.example/v1?key=secret').catch(() => {})

  expect(endTest).toThrow("a test called fetch('https://model.example/v1'). Use a stub.")
  expect(endTest).not.toThrow()
  expect(realFetch).not.toHaveBeenCalled()
})

it.each([
  'https://localhost.example/',
  'https://127.0.0.1.example/',
  new Request('http://10.0.0.1/'),
])('refuses %s', async (input) => {
  await expect(fetch(input)).rejects.toThrow('This suite is offline')
  expect(endTest).toThrow('This suite is offline')
})

it.each([
  'http://localhost:80/',
  'http://127.0.0.1/',
  'http://[::1]:1/',
  'http://site.localhost/',
  'data:,x',
])('lets %s through', async (url) => {
  expect(await (await fetch(url)).text()).toBe('local')
  expect(endTest).not.toThrow()
})

describe('a redirect', () => {
  const answers = (hops: Record<string, [status: number, location: string]>) => {
    const sent: Request[] = []
    realFetch.mockImplementation(async (input, init) => {
      const request = new Request(input, init)
      sent.push(request)
      const hop = hops[request.url]
      return hop
        ? new Response(null, { status: hop[0], headers: { Location: hop[1] } })
        : new Response('local')
    })
    return sent
  }

  it('to another machine is refused', async () => {
    const sent = answers({
      'http://localhost/a': [302, '/b'],
      'http://localhost/b': [307, 'https://model.example/v1?key=secret'],
    })
    await expect(fetch('http://localhost/a')).rejects.toThrow('This suite is offline')
    expect(endTest).toThrow("a test called fetch('https://model.example/v1'). Use a stub.")
    expect(sent.map(({ url }) => url)).toEqual(['http://localhost/a', 'http://localhost/b'])
  })

  it('to this machine is followed, as fetch() does', async () => {
    const init = { method: 'POST', body: 'x', headers: { Authorization: 'key', 'X-Id': '1' } }
    for (const [status, method, body] of [
      [303, 'GET', ''],
      [302, 'GET', ''],
      [308, 'POST', 'x'],
    ] as const) {
      for (const input of ['http://localhost/a', new Request('http://localhost/a', init)]) {
        const sent = answers({ 'http://localhost/a': [status, 'http://127.0.0.1/b'] })
        const response = await fetch(input, input instanceof Request ? undefined : init)
        expect(await response.text()).toBe('local')
        expect(sent[1]).toMatchObject({ method, url: 'http://127.0.0.1/b' })
        expect(await sent[1]!.text()).toBe(body)
        // The credential was for the other address
        expect(sent[1]!.headers.get('Authorization')).toBeNull()
        expect(sent[1]!.headers.get('X-Id')).toBe('1')
      }
    }
  })

  it('is given back to a caller that wants to see it', async () => {
    answers({ 'http://localhost/a': [302, 'https://model.example/'] })
    expect((await fetch('http://localhost/a', { redirect: 'manual' })).status).toBe(302)
    expect(endTest).not.toThrow()
  })

  it('does not go on for ever', async () => {
    answers({ 'http://localhost/a': [302, '/a'] })
    await expect(fetch('http://localhost/a')).rejects.toThrow('Too many redirects')
  })
})

it('refuses an EventSource to another machine', () => {
  expect(() => new EventSource('https://model.example/events?key=secret')).toThrow('is offline')
  expect(endTest).toThrow("a test called new EventSource('https://model.example/events').")
  expect(new EventSource('http://localhost:1/')).toBeInstanceOf(LocalEventSource)
})

it('refuses a WebSocket to another machine, and keeps the rest of the class', () => {
  expect(() => new WebSocket('wss://model.example/ws?key=secret')).toThrow('This suite is offline')
  expect(endTest).toThrow("a test called new WebSocket('wss://model.example/ws'). Use a stub.")
  expect(new WebSocket('ws://localhost:1/')).toBeInstanceOf(LocalWebSocket)
  expect(WebSocket.READY_STATE_OPEN).toBe(SuiteWebSocket.READY_STATE_OPEN)
  expect(endTest).not.toThrow()
})
