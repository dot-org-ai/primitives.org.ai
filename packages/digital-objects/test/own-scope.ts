import { AsyncLocalStorage } from 'node:async_hooks'
import { onTestFinished, test } from 'vitest'

/**
 * Tests that each have something of their own, which `own()` gives them.
 *
 * Vitest cannot stop a test that reaches its time limit. It goes on beside the next one, and would
 * change whatever the two share. For a test that has ended, `own()` throws, so it stops at its next
 * use. Call it before runInDurableObject(), whose callback runs in another request.
 *
 * `reuse` gets what a test had, if it passed. Otherwise the test may still be using it.
 */
export function testsWithOwn<Own>(make: () => Own, reuse?: (own: Own) => Promise<void>) {
  const running = new AsyncLocalStorage<{ own: Own; over: boolean }>()

  const within =
    <Args extends unknown[]>(run: (...args: Args) => Promise<void>) =>
    (...args: Args) => {
      const scope = { own: make(), over: false }
      onTestFinished(async ({ state }) => {
        scope.over = true
        if (state === 'pass') await reuse?.(scope.own)
      })
      return running.run(scope, () => run(...args))
    }

  const it = Object.assign(
    (name: string, run: () => Promise<void>, timeout?: number) => test(name, within(run), timeout),
    {
      each:
        <Case>(cases: readonly Case[]) =>
        (name: string, run: (value: Case) => Promise<void>, timeout?: number) =>
          test.each(cases as Case[])(
            name,
            within(run as (...args: unknown[]) => Promise<void>),
            timeout
          ),
    }
  )

  const own = (): Own => {
    const scope = running.getStore()
    if (!scope || scope.over) throw Error('test_over')
    return scope.own
  }
  return { it, own }
}
