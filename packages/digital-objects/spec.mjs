import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import {
  ZERO,
  sealVersion,
  canonical,
  frozenV1,
  readVersion,
  validateHead,
  verifyReceiptPage,
} from './src/durable-contract.ts'
import { versionReader } from './src/version-schema.ts'
import { journalReader } from './src/journal-reader.ts'
import { sendJournal, auditJournal, basinStream } from './src/durable-pipeline.ts'

// Captured from 264d0cf. The UInt64 maximum is a standalone wire sample, outside the chain.
const v1 = JSON.parse(readFileSync(new URL('./test/fixtures/cdc-v1.json', import.meta.url), 'utf8'))
const samples = [...v1.rows, v1.high]
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const positions = [0, 1, 2, 3, 4]
function checkpoint(position) {
  if (position === 4) return v1.pin
  const digest = position === 0 ? '0'.repeat(64) : JSON.parse(v1.rows[position - 1]).digest
  return { ...v1.route, seq: String(position), digest }
}

const route = {
  tenant: 'one',
  ns: 'listings',
  env: 'test',
  branch: 'main',
  variant: 'control',
  owner: 'writer',
  obj: 'local',
  gen: 1,
  epoch: 1,
}
function version(seq, prev, changes = {}) {
  return sealVersion({
    ...route,
    seq,
    prev,
    actor: 'buyer',
    session: 'web',
    act: 'save-' + seq,
    step: 1,
    ts: 1,
    source: 'test',
    type: 'Bookmark',
    id: 'home',
    event: 'saved',
    deleted: 0,
    rels: [],
    data: '{"release":"R' + seq + '"}',
    content: '',
    ...changes,
  })
}
const one = version('1', ZERO)
const two = version('2', one.digest)
const rows = {
  one,
  two,
  fork: version('2', one.digest, { data: '{}' }),
  foreign: version('1', ZERO, { tenant: 'other' }),
}
const envelopes = {}
for (const [name, row] of Object.entries(rows))
  envelopes[name] = JSON.stringify({ payload: canonical(row) })
const choices = ['empty', 'one', 'two', 'fork', 'foreign']

// A deliberately artificial format exercises the real dispatch and audit loop.
// Its reader is local to this specification. It cannot be installed at runtime.
const rehearsal = journalReader(
  versionReader(
    new Map([
      [1, readVersion],
      [
        2,
        (row) => {
          const { digest, ...body } = row
          validateHead(row)
          if (body.testOnly !== true || hash(canonical(body)) !== digest)
            throw Error('digest_mismatch')
          return row
        },
      ],
    ])
  )
)

function history(schemas, fault) {
  let prev = ZERO
  return schemas.map((schema, i) => {
    if (i === 1 && fault === 'broken') prev = 'e'.repeat(64)
    const seq = String(i + 1)
    const trial = { ...route, seq, prev, schema, testOnly: true }
    const row = schema === 1 ? version(seq, prev) : { ...trial, digest: hash(canonical(trial)) }
    prev = row.digest
    return row
  })
}

export default [
  {
    id: 'cdc-schema-replay',
    given: 'three changes in every combination of v1 and a synthetic future format',
    when: 'the current reader or a test-only dual reader audits a pinned history',
    then: 'only supported complete chains reach the pin, including exact retries in reverse order',
    domains: {
      first: [1, 2],
      middle: [1, 2],
      last: [1, 2],
      reader: ['current', 'rehearsal'],
      fault: ['none', 'retry', 'gap', 'broken', 'changed', 'wrong-pin', 'unknown'],
    },
    model({ first, middle, last, reader, fault }) {
      const delivered = fault === 'gap' ? [first, last] : [first, middle, last]
      if (fault === 'unknown' || (reader === 'current' && delivered.includes(2)))
        return 'unknown_sink_schema'
      return {
        none: { complete: true, unique: 3, duplicates: 0 },
        retry: { complete: true, unique: 3, duplicates: 1 },
        gap: { complete: false, missing: '2' },
        broken: 'broken_chain',
        changed: 'digest_mismatch',
        'wrong-pin': 'pin_mismatch',
      }[fault]
    },
    observe({ first, middle, last, reader, fault }) {
      const rows = history([first, middle, last], fault)
      const pin = { ...route, seq: '3', digest: rows[2].digest }
      if (fault === 'wrong-pin') pin.digest = 'b'.repeat(64)
      if (fault === 'retry') rows.reverse().push(rows[1])
      if (fault === 'gap') rows.splice(1, 1)
      if (fault === 'unknown') rows.push({ schema: 3 })
      if (fault === 'changed') rows[2].digest = 'b'.repeat(64)
      const files = rows.map((row) => JSON.stringify({ payload: canonical(row) }))
      const audit = reader === 'current' ? auditJournal : rehearsal.auditJournal
      try {
        return audit(pin, files)
      } catch (error) {
        if (
          !['unknown_sink_schema', 'broken_chain', 'digest_mismatch', 'pin_mismatch'].includes(
            error.message
          )
        )
          throw error
        return error.message
      }
    },
  },
  {
    id: 'cdc-v1-wire',
    given: 'historical create, reserve, unlink, delete and maximum sequence records',
    when: 'a writer seals each change and hands it to the stream',
    then: 'the original row bytes, single payload column and frozen create projection survive',
    domains: { index: samples.map((_, i) => i) },
    model({ index }) {
      const payload = samples[index]
      return {
        row: hash(payload),
        sends: [hash(JSON.stringify([{ payload }]))],
        frozen: index === 0 ? v1.frozen : null,
      }
    },
    async observe({ index }) {
      const { schema: _schema, digest: _digest, h: _h, ...fields } = JSON.parse(samples[index])
      const row = sealVersion(fields)
      const sends = []
      const stream = {
        async send(records) {
          sends.push(hash(JSON.stringify(records)))
        },
      }
      await sendJournal(stream, v1.route, [row])
      return {
        row: hash(canonical(row)),
        sends,
        frozen: index === 0 ? frozenV1(row, v1.route) : null,
      }
    },
  },
  {
    id: 'cdc-v1-replay',
    given: 'two checkpoints in the original four change journal',
    when: 'a reader audits the records after the first checkpoint through the second',
    then: 'every forward or empty interval is complete and reversed intervals are rejected',
    domains: { after: positions, through: positions },
    model: ({ after, through }) =>
      after > through
        ? 'invalid_interval'
        : { complete: true, unique: through - after, duplicates: 0 },
    observe({ after, through }) {
      const files = v1.rows.slice(after, through).map((payload) => JSON.stringify({ payload }))
      try {
        return auditJournal(checkpoint(through), files, checkpoint(after))
      } catch (error) {
        if (error.message !== 'invalid_interval') throw error
        return error.message
      }
    },
  },
  {
    id: 'receipt-recovery',
    given: 'a journal pinned at deletion and a page of receipts spanning a reservation',
    when: 'a recovery reader checks the page, its continuation and the reservation against the journal',
    then: 'only matching evidence advances the cursor, even when altered evidence is checksummed again',
    domains: {
      after: [0, 1],
      through: [2, 3, 4],
      fault: [
        'none',
        'gap',
        'generation',
        'prior-route',
        'digest',
        'step',
        'order',
        'print',
        'cursor',
        'checksum',
      ],
    },
    model({ through, fault }) {
      if (fault !== 'none') return 'invalid_receipt_evidence'
      return through === 4 ? null : String(through)
    },
    observe({ after, through, fault }) {
      const rows = v1.rows.slice(after, through).map((text) => JSON.parse(text))
      const previous = checkpoint(after)
      // The key and input hash require independent trust. This checks only what the journal proves.
      const receipts = rows.map((row) => ({
        ...checkpoint(Number(row.seq)),
        act: row.act,
        step: row.step,
        key: 'key-' + row.seq,
        inputHash: hash('intent-' + row.seq),
        result: row.seq === '2' ? { order: 'order:1', print: 40 } : { type: 'Edition', id: 'one' },
      }))
      const index = 1 - after
      const reserve = receipts[index]
      if (fault === 'gap') {
        rows.splice(index, 1)
        receipts.splice(index, 1)
      }
      if (fault === 'generation') reserve.gen++
      if (fault === 'prior-route') previous.branch = 'preview'
      if (fault === 'digest') reserve.digest = 'f'.repeat(64)
      if (fault === 'step') reserve.step++
      if (fault === 'order') reserve.result.order = 'order:2'
      if (fault === 'print') reserve.result.print++
      const next = through === 4 ? null : String(through)
      const body = { pin: v1.pin, after: String(after), next, receipts }
      if (fault === 'cursor') body.next = next === null ? '4' : null
      const evidenceHash = fault === 'checksum' ? ZERO : hash(canonical(body))
      try {
        verifyReceiptPage({ ...body, evidenceHash }, v1.pin, previous, rows)
        return body.next
      } catch (error) {
        if (error.message !== 'invalid_receipt_evidence') throw error
        return error.message
      }
    },
  },
  {
    id: 'journal-completeness',
    given:
      'a trusted two-write head and three deliveries that can repeat, fork, cross tenants or disappear',
    when: 'a reader checks the private R2 records in arrival order',
    then: 'only the exact two positions in either order with optional exact retries prove the head',
    domains: { first: choices, second: choices, third: choices },
    model(input) {
      const set = new Set(Object.values(input))
      return set.has('one') && set.has('two') && !set.has('fork') && !set.has('foreign')
    },
    observe({ first, second, third }) {
      const files = [first, second, third]
        .filter((key) => key !== 'empty')
        .map((key) => envelopes[key])
      try {
        return auditJournal(two, files).complete
      } catch (error) {
        if (!['outside_interval', 'pin_mismatch', 'conflicting_replay'].includes(error.message))
          throw error
        return false
      }
    },
  },
  {
    id: 'journal-handoff',
    given: 'a committed change, a matching or stale generation and a stream response',
    when: 'a self-hosted writer attempts delivery',
    then: 'only current rows reach the stream and only a successful response completes the handoff',
    domains: { gen: [1, 2], status: [200, 202, 400, 429, 503] },
    model: ({ gen, status }) => [gen === 1 ? 1 : 0, gen === 1 && status < 300],
    async observe({ gen, status }) {
      let calls = 0
      const stream = basinStream('test', 'synthetic', async (_url, init) => {
        if (init.body !== '[' + envelopes.one + ']') throw Error('unexpected payload')
        calls++
        return new Response(null, { status })
      })
      try {
        await sendJournal(stream, { ...route, gen }, [one])
        return [calls, true]
      } catch (error) {
        if (!['invalid_journal_batch', 'stream_rejected_' + status].includes(error.message))
          throw error
        return [calls, false]
      }
    },
  },
]
