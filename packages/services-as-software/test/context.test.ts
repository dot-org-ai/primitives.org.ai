import { expect, it } from 'vitest'
import { serviceContext } from '../src/context.js'

it('retains the bound service receiver and leaves absent operations unavailable', async () => {
  const port = {
    async ask(question: string) {
      expect(this).toBe(port)
      return question
    },
  }
  const $ = serviceContext(port).members
  expect($.service).not.toHaveProperty('order')
  expect(await $.service.ask('Available?')).toBe('Available?')
})
