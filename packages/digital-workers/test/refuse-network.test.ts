import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { refuseNetwork } from '../../config/testing/refuse-network.js'

const suiteFetch = globalThis.fetch
const SuiteWebSocket = globalThis.WebSocket
const realFetch = vi.fn(async () => new Response('local'))
class LocalWebSocket {
  constructor(readonly url: string) {}
}
// For the constants of the class: without them the test runner drops its own messages
Object.setPrototypeOf(LocalWebSocket, SuiteWebSocket)
let endTest: () => void

beforeEach(() => {
  realFetch.mockClear()
  globalThis.fetch = realFetch
  globalThis.WebSocket = LocalWebSocket as never
  refuseNetwork((check) => (endTest = check))
})
afterEach(() => {
  globalThis.fetch = suiteFetch
  globalThis.WebSocket = SuiteWebSocket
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

it('refuses a WebSocket to another machine, and keeps the rest of the class', () => {
  expect(() => new WebSocket('wss://model.example/ws?key=secret')).toThrow('This suite is offline')
  expect(endTest).toThrow("a test called new WebSocket('wss://model.example/ws'). Use a stub.")
  expect(new WebSocket('ws://localhost:1/')).toBeInstanceOf(LocalWebSocket)
  expect(WebSocket.READY_STATE_OPEN).toBe(SuiteWebSocket.READY_STATE_OPEN)
  expect(endTest).not.toThrow()
})
