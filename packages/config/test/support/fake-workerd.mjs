import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = (path) => fileURLToPath(new URL(path, import.meta.url))
const guard = pathToFileURL(here('../../testing/end-workerd.ts')).href

/**
 * Stays until something ends it, or until the test is gone. The test has the other end of the pipe 3,
 * which closes with it, however it ends: also by SIGKILL, when no code of it runs any more.
 */
const program = `
  const pipe = new (require('node:net').Socket)({ fd: 3 })
  pipe.on('error', () => {}).on('close', () => process.exit()).resume()
`

/** Ends like Vitest 3.0: a listener for `exit` calls process.exit(), so no later listener runs */
const vitest = (workerd) => `
  import { spawn } from 'node:child_process'
  import { endWorkerdOnExit } from ${JSON.stringify(guard)}
  const onExit = () => process.exit()
  for (const event of ['SIGINT', 'SIGTERM', 'exit']) process.once(event, onExit)
  if (process.argv.includes('guarded')) endWorkerdOnExit() // The config loads after that
  const stdio = ['ignore', 'ignore', 'ignore', 3]
  const child = spawn(${JSON.stringify(workerd)}, ['-e', ${JSON.stringify(program)}], { stdio })
  process.once('exit', () => child.kill('SIGKILL')) // As Miniflare does
  child.once('spawn', () => console.log(child.pid))
  process.stdin.once('data', () => Promise.reject(new Error('connect EADDRNOTAVAIL')))
`

/** Whether a process still runs after a second */
export async function staysAlive(pid) {
  for (let tries = 0; tries < 20; tries++) {
    try {
      process.kill(pid, 0)
    } catch {
      return false
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return true
}

/**
 * Starts a process that ends like Vitest, with a child that has the name of workerd, and gives both to
 * `run`. After it, neither of them is left, also if `run` or the start failed.
 */
export async function withWorkerd(args, run) {
  const scratch = mkdtempSync(join(tmpdir(), 'workerd-law-'))
  const workerd = join(scratch, 'workerd')
  symlinkSync(process.execPath, workerd)
  const parent = spawn(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', vitest(workerd), 'x', ...args],
    { cwd: here('../..'), stdio: ['pipe', 'pipe', 'inherit', 'pipe'] }
  )
  try {
    const [first] = await Promise.race([
      once(parent.stdout, 'data'),
      once(parent, 'exit').then(([code]) => {
        throw new Error(`It ended with ${code} before workerd started`)
      }),
    ])
    return await run({ parent, pid: Number(String(first)) })
  } finally {
    parent.kill('SIGKILL')
    parent.stdio[3].destroy()
    rmSync(scratch, { recursive: true, force: true })
  }
}
