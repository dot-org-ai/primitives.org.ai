import { expect, it } from 'vitest'
import { browse, read } from '../src/index.js'

// Both returned content that did not come from the page: read() asked a model, which had only the URL
it('read() says that it is not supported', () => {
  const message = 'read() is not supported yet'
  expect(() => read`https://example.com`).toThrow(message)
  expect(() => read('https://example.com')).toThrow(message)
})

it('browse() says that it is not supported', async () => {
  const message = 'browse() is not supported yet'
  await expect(browse`https://example.com`).rejects.toThrow(message)
  await expect(browse('https://example.com')).rejects.toThrow(message)
})
