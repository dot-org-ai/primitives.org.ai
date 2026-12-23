/** `ai-functions/generate` is enough for code that calls a model and handles its errors. */
import { expect, it } from 'vitest'
import * as main from '../src/index.js'
import * as generate from '../src/generate.js'

it('has the functions and the errors that they throw, the same as the main entry', () => {
  const names = [
    'BrokenStreamError',
    'BudgetExceededError',
    'OutputLimitError',
    'cutOffReason',
    'generateObject',
    'generateText',
    'streamObject',
    'streamText',
  ] as const
  for (const name of names) {
    expect(generate[name], name).toBeTypeOf('function')
    expect(generate[name], name).toBe(main[name])
  }
})
