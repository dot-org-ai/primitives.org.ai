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
]
