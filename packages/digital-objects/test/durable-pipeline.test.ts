import { expect, test, vi } from 'vitest'
import { canonical, sealVersion, ZERO, type Version } from '../src/durable-contract.js'
import { auditJournal, basinStream, sendJournal } from '../src/durable-pipeline.js'

const route = {
  tenant: 'catalog',
  env: 'test',
  ns: 'homes.example',
  branch: 'main',
  variant: 'A',
  owner: 'bookmarks',
  gen: 1,
  epoch: 2,
  obj: 'primary',
}
function row(seq: string, prev: string, content = 'address: "A"') {
  return sealVersion({
    ...route,
    seq,
    prev,
    actor: 'buyer',
    session: 'test',
    act: 'save-' + seq,
    step: 1,
    ts: 1,
    source: 'test',
    type: 'Bookmark',
    id: 'A',
    event: 'saved',
    deleted: 0,
    rels: [],
    data: '{}',
    content,
  })
}
const one = row('1', ZERO)
const two = row('2', one.digest)
const three = row('3', two.digest)
const wrap = (value: Version) => JSON.stringify({ payload: canonical(value) })

test('audit reports actual coverage, gaps and duplicates across independent intervals', () => {
  const files = ['[' + wrap(three) + ',' + wrap(two) + ']\n' + wrap(two) + '\n']
  expect(auditJournal(three, files, one)).toEqual({ complete: true, unique: 2, duplicates: 1 })
  expect(auditJournal(three, files)).toEqual({ complete: false, missing: '1' })
  expect(auditJournal(three, [wrap(one), wrap(three)])).toEqual({ complete: false, missing: '2' })
  expect(auditJournal(three, [wrap(one), wrap(two)])).toEqual({ complete: false, missing: '3' })
  expect(() => auditJournal(two, files)).toThrow('outside_interval')
  expect(() => auditJournal(three, files, { ...one, epoch: 3 })).toThrow('invalid_interval')
  const high = row('9007199254740992', one.digest)
  const last = row('9007199254740993', high.digest)
  expect(auditJournal(last, [wrap(last)], high).complete).toBe(true)
})

test('no ambiguous, modified, divergent or mis-scoped evidence can certify a pin', () => {
  const fork = row('2', one.digest, 'other')
  const duplicateKey = wrap(fork).slice(0, -1) + ',' + wrap(two).slice(1)
  for (const file of [
    duplicateKey,
    '[]',
    wrap({ ...two, content: 'modified' }),
    JSON.stringify({ payload: JSON.stringify(two) }),
    JSON.stringify({ payload: canonical(two), extra: true }),
  ])
    expect(() => auditJournal(two, [file], one)).toThrow()
  expect(() => auditJournal(two, [wrap(fork)], one)).toThrow('pin_mismatch')
  expect(() => auditJournal(two, [wrap(two), wrap(fork)], one)).toThrow('conflicting_replay')
  expect(() => auditJournal(three, [wrap(fork), wrap(three)], one)).toThrow('broken_chain')
})

test('no partial dispatch for sparse, noncontiguous, malformed or oversized batches', async () => {
  const send = vi.fn(async () => {})
  const sparse = [one, two, three]
  delete sparse[1]
  for (const batch of [[], sparse, [one, three], [one, { ...two, digest: one.digest }]]) {
    await expect(sendJournal({ send }, route, batch)).rejects.toThrow()
  }
  const large = row('1', ZERO, 'é'.repeat(2_500_000))
  await expect(sendJournal({ send }, route, [large])).rejects.toThrow('stream_batch_budget')
  expect(send).not.toHaveBeenCalled()
})

test('transport rejects non-promises, failures and untrusted URLs and preserves signed-in host headers', async () => {
  await expect(sendJournal({ send: () => undefined as never }, route, [one])).rejects.toThrow(
    'unconfirmed_handoff'
  )
  expect(() => basinStream('host/path', 'test')).toThrow('invalid_stream_configuration')
  const send = vi.fn(async () => {
    throw Error('offline')
  })
  await expect(sendJournal({ send }, route, [one])).rejects.toThrow('offline')
  const post = vi.fn(async () => new Response(null, { status: 204 }))
  await sendJournal(basinStream('stream-id', 'test', post), route, [one, two])
  expect(post).toHaveBeenCalledWith('https://stream-id.ingest.cloudflare.com', {
    method: 'POST',
    redirect: 'error',
    headers: { Authorization: 'Bearer test', 'Content-Type': 'application/json' },
    body: '[' + wrap(one) + ',' + wrap(two) + ']',
  })
})
