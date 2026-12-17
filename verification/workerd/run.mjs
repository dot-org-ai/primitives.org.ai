import assert from 'node:assert/strict'
import workerd from 'workerd'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'

export async function runWorkerd(config, directory, test) {
  // The npm CLI shim can discard the listener pipe when lifecycle scripts are disabled.
  const worker = spawn(
    workerd.default,
    [
      'serve',
      fileURLToPath(config),
      '--experimental',
      '--data-dir',
      directory,
      '-s',
      'http=127.0.0.1:0',
      '--control-fd',
      '3',
    ],
    { stdio: ['ignore', 'ignore', 'inherit', 'pipe'] }
  )
  const exit = once(worker, 'close')
  const timer = setTimeout(() => worker.kill('SIGKILL'), 30000)
  try {
    const events = createInterface({ input: worker.stdio[3] })
    for await (const line of events) {
      const event = JSON.parse(line)
      if (event.event !== 'listen' || !event.port) continue
      const request = async (path, method = 'GET', status = 200, body) => {
        const r = await fetch('http://127.0.0.1:' + event.port + path, { method, body })
        assert.equal(r.status, status, path)
        if (status === 200) return r.json()
      }
      return await test(request)
    }
    throw Error('No workerd listener')
  } finally {
    worker.kill('SIGTERM')
    await exit
    clearTimeout(timer)
  }
}
