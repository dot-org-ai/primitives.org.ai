import { registerHooks } from 'node:module'

// Only the runner's RPC base class needs a stand-in for this local test of result accounting.
const runnerURL = new URL('./src/runner.ts', import.meta.url).href
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers' && context.parentURL === runnerURL) {
      return { url: 'data:text/javascript,export class RpcTarget {}', shortCircuit: true }
    }
    return next(specifier, context)
  },
})
const { createRunner } = await import('./src/runner.ts').finally(() => hook.deregister())

export default [
  {
    id: 'suite-accounting',
    given: 'two checks that can pass fail or be skipped',
    when: 'the suite completes',
    then: 'each check counts toward exactly one outcome and skipped checks never run',
    domains: { first: ['pass', 'fail', 'skip'], second: ['pass', 'fail', 'skip'] },
    model: ({ first, second }) => {
      const count = (outcome) => Number(first === outcome) + Number(second === outcome)
      return {
        total: 2,
        passed: count('pass'),
        failed: count('fail'),
        skipped: count('skip'),
        runs: 2 - count('skip'),
      }
    },
    observe: async ({ first, second }) => {
      const runner = createRunner()
      let runs = 0
      for (const [name, outcome] of Object.entries({ first, second })) {
        const execute = async () => {
          runs++
          if (outcome === 'fail') throw Error('failed check')
        }
        if (outcome === 'skip') runner.skip(name, execute)
        else runner.it(name, execute)
      }
      const { total, passed, failed, skipped } = await runner.run()
      return { total, passed, failed, skipped, runs }
    },
  },
  {
    id: 'verification-prerequisites',
    given: 'a shared fixture and a scoped prerequisite for a release check',
    when: 'setup or the check itself may fail before a new suite starts',
    then: 'failed prerequisites block dependent checks and reset isolates the next suite',
    domains: { failure: ['none', 'setup', 'scope', 'check'] },
    model: ({ failure }) => {
      const traces = {
        none: ['setup', 'scope', 'check', 'sibling'],
        setup: ['setup'],
        scope: ['setup', 'scope', 'sibling'],
        check: ['setup', 'scope', 'check', 'sibling'],
      }
      const failed = failure === 'none' ? 0 : failure === 'setup' ? 2 : 1
      return { failed, passed: 2 - failed, trace: [...traces[failure], 'fresh'], fresh: [1, 1] }
    },
    observe: async ({ failure }) => {
      const runner = createRunner()
      const trace = []
      const record = (name) => async () => {
        trace.push(name)
        if (failure === name) throw Error('failed ' + name)
      }
      runner.beforeAll(record('setup'))
      runner.describe('release', () => {
        runner.beforeEach(record('scope'))
        runner.it('verify', record('check'))
      })
      runner.it('separate check', record('sibling'))
      const { failed, passed } = await runner.run()
      runner.reset()
      runner.it('next suite', record('fresh'))
      const next = await runner.run()
      return { failed, passed, trace, fresh: [next.total, next.passed] }
    },
  },
]
