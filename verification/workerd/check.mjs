import assert from 'node:assert/strict'
import workerd from 'workerd'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { isDeepStrictEqual } from 'node:util'
import { ownerProperties, purchases, retries } from './progress.mjs'
import { assignments, checkFeature } from '../../packages/digital-specs/src/finite.mjs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import { ZERO, verifyReceiptPage } from '../../packages/digital-objects/src/durable-contract.ts'
import { auditJournal } from '../../packages/digital-objects/src/durable-pipeline.ts'
import { verify } from '../../packages/digital-specs/src/verify.mjs'

async function run(directory, test) {
  const config = fileURLToPath(new URL('./wrangler.jsonc', import.meta.url))
  // The npm CLI shim can discard the listener pipe when lifecycle scripts are disabled.
  const worker = spawn(
    workerd.default,
    [
      'serve',
      config,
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

const directory = await mkdtemp(join(tmpdir(), 'primitive-restart-'))
try {
  const before = await run(directory, async (request) => {
    await request('/denied', 'POST', 403)
    assert.equal((await request('/inspect')).receipts, 0)
    const receipt = await request('/save', 'POST')
    await request('/sweep', 'POST', 503)
    const { committed, delivered } = await request('/inspect')
    assert.equal(delivered.seq, '0')
    assert.equal(committed.seq, '1')
    // Keep the replies in the test driver, then compare them with storage
    // reloaded by an entirely new workerd process.
    const attempts = new Map()
    for (const input of assignments(retries)) {
      const key = JSON.stringify(input)
      attempts.set(key, await request('/retry-task', 'POST', 200, key))
    }
    const orders = new Map()
    for (const input of assignments(purchases)) {
      const result = await request('/purchase', 'POST', 200, JSON.stringify({ input }))
      orders.set(JSON.stringify(input), result)
    }
    return { receipt, committed, attempts, orders }
  })
  await run(directory, async (request) => {
    const retry = await request('/save', 'POST')
    await request('/sweep', 'POST', 204)
    const { page, history, saved, files } = await request('/evidence')
    const state = await request('/inspect')
    const pin = before.committed
    verifyReceiptPage(page, pin, { ...pin, seq: '0', digest: ZERO }, history)
    assert.deepEqual(page.receipts, [before.receipt])
    assert.deepEqual(retry, before.receipt)
    assert.deepEqual(state.committed, pin)
    const checks = [
      ['only-receipt', 1, state.receipts],
      ['pinned-reference', { listing: 'A', release: 'R1' }, JSON.parse(saved.data)],
      ['handoff', '1', state.delivered.seq],
      ['no-implicit-audit', '0', state.audited.seq],
      ['no-implicit-publication', '0', state.published.seq],
      ['private-rolls', { complete: true, unique: 1, duplicates: 1 }, auditJournal(pin, files)],
      ['missing-tail', { complete: false, missing: '1' }, auditJournal(pin, [])],
    ]
    const report = verify({
      claims: checks.map(([id, expected]) => ({ id, expected })),
      observations: checks.map(([id, , actual]) => ({ id, actual })),
    })
    console.log(JSON.stringify(report))
    assert.equal(report.passed, true)
    const model = await ownerProperties(async (input, path = '/progress') => {
      const key = JSON.stringify(input)
      if (path === '/purchase') {
        const { payload, originals, outcome, state } = before.orders.get(key)
        const retry = await request(path, 'POST', 200, JSON.stringify({ input, payload }))
        let result = retry.outcome
        if (Array.isArray(result)) {
          if (originals.length === 0) result = result.map((receipt) => receipt.seq)
          else result = isDeepStrictEqual(originals, result) ? 'same' : 'changed'
        }
        return {
          first: outcome,
          before: state,
          restored: isDeepStrictEqual(state, retry.reloaded),
          retry: result,
          after: retry.state,
        }
      }
      if (path !== '/retry-state') return request(path, 'POST', 200, key)
      const { id, accepted, refused } = before.attempts.get(key)
      return { accepted, refused, ...(await request(path, 'POST', 200, id)) }
    })
    const feature = await readFile(new URL('progress.feature', import.meta.url), 'utf8')
    const progress = await checkFeature(feature, model, 'progress.feature')
    console.log(JSON.stringify(progress.coverage))
    assert.deepEqual(progress.counterexamples, [])
    assert.equal(progress.passed, true)
  })
} finally {
  await rm(directory, { recursive: true, force: true })
}
