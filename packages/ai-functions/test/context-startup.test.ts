import { describe, it, expect } from 'vitest'
import { getModel, withContext } from '../src/context.js'

const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Started while this file loads, before anything the context module does in the background can finish
const atStartup = Promise.all(
  ['first', 'second', 'third'].map((model, index) =>
    withContext({ model }, async () => {
      await later(30 - index * 10)
      return getModel()
    })
  )
)

describe('withContext() at startup', () => {
  it('keeps the first concurrent calls apart', async () => {
    expect(await atStartup).toEqual(['first', 'second', 'third'])
  })
})
