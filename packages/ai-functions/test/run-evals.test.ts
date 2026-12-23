/** The exit code of the script, which a build looks at */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const runEval = vi.hoisted(() => vi.fn())
vi.mock('../src/eval/runner.js', async (importActual) => ({
  ...(await importActual<object>()),
  runEval,
}))

const { argv, exitCode } = process
beforeEach(() => {
  vi.resetModules()
  process.argv = ['node', 'run-evals.ts', '--math']
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  process.argv = argv
  process.exitCode = exitCode
  vi.restoreAllMocks()
})

const summary = { name: 'Math', failedScorers: 2, totalCost: 0, totalTime: 0 }
it.each([
  ['a score', async () => ({ ...summary, avgScore: 0.1 }), undefined],
  ['no score', async () => ({ ...summary, avgScore: null }), 1],
  ['a failure', async () => Promise.reject(new Error('no models')), 1],
])('with %s', async (_, result, code) => {
  runEval.mockImplementation(result)
  await import('../evals/run-evals.js')
  // Its last line, or the error
  await vi.waitFor(() => {
    const said = [vi.mocked(console.log), vi.mocked(console.error)].flatMap(
      ({ mock }) => mock.calls
    )
    expect(said.join()).toMatch(/Total Time|no models/)
  }, 10_000)
  await new Promise((resolve) => setTimeout(resolve))
  expect(process.exitCode).toBe(code)
})
