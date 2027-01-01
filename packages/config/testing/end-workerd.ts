import { ChildProcess } from 'node:child_process'
import { basename } from 'node:path'

/** On `process`, because each load of a Vitest config in watch mode has its own copy of this file */
const LISTENING = Symbol.for('primitives.endWorkerdOnExit')

/**
 * Ends the workerd processes of a Vitest run together with Vitest, however it ends. Call it in
 * the Vitest config of a Workers suite.
 *
 * Miniflare ends its workerd in a listener for `exit`. Vitest 3.0 calls `process.exit()` in an
 * earlier listener for `exit`, and Node.js then runs no later one. So one unhandled rejection, such
 * as EADDRNOTAVAIL when the machine has no free port, or Ctrl+C, left one workerd for each test
 * file. This listener goes before all of them.
 *
 * SIGHUP, from a terminal that closes, ends Node.js without `exit` unless something listens for it.
 * Nothing can act on SIGKILL.
 */
export function endWorkerdOnExit(): void {
  const state = process as { [LISTENING]?: true }
  if (state[LISTENING]) return
  state[LISTENING] = true

  process.prependOnceListener('exit', () => {
    // Not in the types of Node.js, but in each version that we support
    const { _getActiveHandles } = process as { _getActiveHandles?: () => unknown[] }
    for (const handle of _getActiveHandles?.call(process) ?? []) {
      if (handle instanceof ChildProcess && basename(handle.spawnfile) === 'workerd') {
        handle.kill('SIGKILL')
      }
    }
  })
  process.once('SIGHUP', () => process.exit(129))
}
