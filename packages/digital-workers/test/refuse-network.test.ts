import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { refuseNetwork } from '../../config/testing/refuse-network.js'

const suiteFetch = globalThis.fetch
const realFetch = vi.fn(async () => new Response('local'))
let endTest: () => void

beforeEach(() => {
  realFetch.mockClear()
  globalThis.fetch = realFetch
  refuseNetwork((check) => (endTest = check))
})
afterEach(() => {
  globalThis.fetch = suiteFetch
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
