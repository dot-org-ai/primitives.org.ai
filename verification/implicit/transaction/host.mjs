import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { prepareLedger } from '../grant.mjs'
import table from '../grant-table.json' with { type: 'json' }

// The Lean program supplies each SQL string, bound argument and final reply.
// This local driver grants a reviewed program access to a disposable test database.
export async function runTransaction(db, input, fault = 'none') {
  if (typeof db.isTransaction !== 'boolean')
    throw Error('This transaction needs SQLite transaction state (Node 22.16+)')
  if (db.isTransaction) throw Error('Expected a private connection without an active transaction')
  prepareLedger(db, input)
  const file = fileURLToPath(new URL('Program.lean', import.meta.url))
  const child = spawn(process.env.LEAN ?? 'lean', ['-DwarningAsError=true', '--run', file], {
    stdio: ['pipe', 'pipe', 'inherit'],
    timeout: 15000,
  })
  const stopped = new Promise((resolve) => {
    child.once('error', (error) => resolve({ error }))
    child.once('close', (code, signal) => resolve({ code, signal }))
  })
  let writeError
  child.stdin.on('error', (error) => {
    writeError = error
  })
  const lines = createInterface({ input: child.stdout })
  const send = (value) => child.stdin.write(JSON.stringify(value) + '\n')
  let result
  try {
    send({ table, input, fault })
    for await (const line of lines) {
      const [op, payload, args] = JSON.parse(line)
      if (result !== undefined) throw Error('Command after final reply')
      if (op === 'run') {
        db.prepare(payload).run(...args)
        send(true)
      } else if (op === 'exists') send(!!db.prepare(payload).get(...args))
      else if (op === 'reply') result = payload
      else throw Error('Unknown transaction command')
    }
    const { error, code, signal } = await stopped
    if (error || writeError) throw error ?? writeError
    if ((code === 75 || code === 76) && result === undefined) process.exit(code)
    if (code !== 0 || !result || db.isTransaction)
      throw Error('Lean transaction failed: ' + (signal ?? code))
    return result
  } finally {
    child.stdin.end()
    if (child.exitCode === null && child.pid) child.kill()
    await stopped
    if (db.isTransaction) db.exec('ROLLBACK')
  }
}
