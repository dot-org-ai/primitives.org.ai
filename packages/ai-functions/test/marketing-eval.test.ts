/** The exit code of the script, which a build looks at */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const generateObject = vi.hoisted(() => vi.fn())
vi.mock('../src/generate.js', async (importActual) => ({
  ...(await importActual<object>()),
  generateObject,
}))
// The script reads the keys of the developer
vi.mock('dotenv', () => ({ config: () => {} }))

const { argv, exitCode } = process
beforeEach(() => {
  vi.resetModules()
  process.argv = ['node', 'marketing.eval.ts']
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
})
afterEach(() => {
  process.argv = argv
  process.exitCode = exitCode
  vi.restoreAllMocks()
})

const answer = {
  title: 'T',
  description: 'D',
  hero: { headline: 'H', subhead: 'S', primaryCTA: 'P', secondaryCTA: 'C' },
  winner: 'A',
  reasoning: 'R',
}
it.each([
  ['answers of all models', async () => ({ object: answer }), undefined],
  ['no copy', async () => Promise.reject(new Error('no key')), 1],
  [
    'a judge that fails',
    async ({ model }: { model: string }) => {
      if (model === 'sonnet') throw new Error('no judge')
      return { object: answer }
    },
    1,
  ],
])('with %s', async (_, generate, code) => {
  generateObject.mockImplementation(generate)
  await import('../evals/marketing.eval.js')
  // Its last lines, or the error that ended it
  await vi.waitFor(() => {
    const isDone = vi.mocked(console.log).mock.calls.join().includes('Sample Outputs')
    const failed = vi.mocked(console.error).mock.calls.some(([said]) => said instanceof Error)
    expect(isDone || failed).toBe(true)
  }, 10_000)
  await new Promise((resolve) => setTimeout(resolve))
  expect(process.exitCode).toBe(code)
})
