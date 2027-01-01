import { expect, it } from 'vitest'
import { browse, image, read, video } from '../src/index.js'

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

// They gave the text of a model, although their type was a Buffer
it.each(Object.entries({ image, video }))('%s() says that it is not supported', (name, make) => {
  const message = `${name}() is not supported yet`
  expect(() => make`a robot`).toThrow(message)
  expect(() => make('a robot')).toThrow(message)
})
