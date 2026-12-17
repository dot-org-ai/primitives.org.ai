import { expect, test } from 'vitest'
import { canonical, frozenV1, sha256, sealVersion, readVersion } from '../src/durable-contract.js'
import { auditJournal, decodeJournal, sendJournal } from '../src/durable-pipeline.js'
import fixture from './fixtures/cdc-v1.json'

const first = fixture.rows[0]!
const wrap = (payload: string) => JSON.stringify({ payload })
const packed = '[' + fixture.rows.map(wrap).join(',') + ']'

test('the original v1 bytes survive owner replay, stream delivery and R2 readback', async () => {
  const rows = decodeJournal(fixture.rows.join('\n') + '\n', 'raw')
  expect(rows.map(canonical)).toEqual(fixture.rows)
  const deliveries: string[] = []
  await sendJournal(
    {
      async send(records) {
        deliveries.push(JSON.stringify(records))
      },
    },
    fixture.route,
    rows
  )
  expect(deliveries).toEqual([packed])
  expect(decodeJournal(deliveries[0]!, 'payload')).toEqual(rows)
  expect(auditJournal(fixture.pin, deliveries)).toEqual({
    complete: true,
    unique: 4,
    duplicates: 0,
  })
  expect(rows[2]!.rels).toEqual([{ deleted: 1, ref: 'https://example.com/A', verb: 'about' }])
  expect(rows[3]).toMatchObject({ deleted: 1, data: '', content: '' })
  expect(frozenV1(rows[0]!, fixture.route)).toEqual(fixture.frozen)
})

test('wide sequence and document integers remain exact outside the legacy range', () => {
  const row = decodeJournal(wrap(fixture.high), 'payload')[0]!
  expect(row.seq).toBe('18446744073709551615')
  expect(row.data).toContain('18446744073709551615')
  expect(canonical(row)).toBe(fixture.high)
  expect(() => frozenV1(row, fixture.route)).toThrow('legacy_version_overflow')
})

test('a previous digest cannot become part of the next sealed payload', () => {
  const row = readVersion(JSON.parse(first))
  const { digest, h: _h, schema: _schema, ...fields } = row
  expect(() => sealVersion(row)).toThrow('invalid_version')
  const withDigest = { ...fields, digest }
  expect(() => sealVersion(withDigest)).toThrow('invalid_version')
  expect(readVersion(sealVersion(fields))).toEqual(row)
})

test('an old writer cannot reseal or dispatch another schema as v1', async () => {
  const row = JSON.parse(first)
  const future = { ...row, schema: 2 }
  expect(() => sealVersion(future)).toThrow('invalid_version')
  expect(() => readVersion({ schema: 'segment/ndjson-v1' })).toThrow('unknown_sink_schema')
  let calls = 0
  await expect(
    sendJournal(
      {
        async send() {
          calls++
        },
      },
      fixture.route,
      [row, future]
    )
  ).rejects.toThrow('unknown_sink_schema')
  expect(calls).toBe(0)
})

test('a future schema stops replay even after a complete prefix', () => {
  const future = '{"schema":2}'
  expect(() => decodeJournal(first + '\n' + future, 'raw')).toThrow('unknown_sink_schema')
  expect(() => decodeJournal(`[${wrap(first)},${wrap(future)}]`, 'payload')).toThrow(
    'unknown_sink_schema'
  )
  expect(() => auditJournal(fixture.pin, [packed, wrap(future)])).toThrow('unknown_sink_schema')
  for (const value of ['"2"', '0', '-1', '1.5', 'null', 'true']) {
    const malformed = first.replace('"schema":1', '"schema":' + value)
    expect(() => decodeJournal(malformed, 'raw')).toThrow(/^(?!.*unknown_sink_schema)/)
  }
})

test('v1 remains closed even when an extra field has a matching digest', () => {
  const { digest: _digest, ...row } = JSON.parse(first)
  const extra = { ...row, future: true }
  const rehashed = canonical({ ...extra, digest: sha256(canonical(extra)) })
  for (const text of [
    rehashed,
    first.replace('"schema":1,', ''),
    first.replace('"content":', '"content": '),
    first.replace('buyer', 'seller'),
    first.slice(1),
  ]) {
    expect(() => decodeJournal(text, 'raw')).toThrow(/^(?!.*unknown_sink_schema)/)
    expect(() => decodeJournal(wrap(text), 'payload')).toThrow(/^(?!.*unknown_sink_schema)/)
  }
})

test('v1 distinguishes invalid journal fields from malformed link deltas', () => {
  const row = JSON.parse(first)
  const link = { verb: 'about', ref: 'A', deleted: 0 }
  expect(() => readVersion({ ...row, actor: 'bad\nlabel' })).toThrow('invalid_version')
  expect(() => readVersion({ ...row, rels: null })).toThrow('invalid_version')
  for (const rels of [
    [null], [{ ...link, extra: true }], [{ ...link, verb: 'x'.repeat(4097) }],
    [{ ...link, ref: 'bad\tref' }], [{ ...link, deleted: 2 }], [link, link],
  ]) {
    expect(() => readVersion({ ...row, rels })).toThrow('invalid_delta')
  }
  expect(() => readVersion({ ...row, deleted: 1, rels: [link] })).toThrow('invalid_delta')
})

test('neither framing accepts duplicate keys, including escaped spellings', () => {
  for (const key of ['schema', '\\u0073chema']) {
    const duplicate = `{"${key}":2,${first.slice(1)}`
    expect(() => decodeJournal(duplicate, 'raw')).toThrow()
    expect(() => decodeJournal(wrap(duplicate), 'payload')).toThrow()
  }
  for (const key of ['payload', '\\u0070ayload']) {
    const duplicate = `{"${key}":"ignored",${wrap(first).slice(1)}`
    expect(() => decodeJournal(`[${duplicate}]`, 'payload')).toThrow()
  }
})

test('a file has one declared framing and only stream envelopes can be batched', () => {
  for (const text of [`[${first}]`, first + '\n' + wrap(first), `[${wrap(first)},${first}]`]) {
    expect(() => decodeJournal(text, 'raw')).toThrow()
    expect(() => decodeJournal(text, 'payload')).toThrow()
  }
})

test('decoder and audit charge the input bytes before trimming and across files', () => {
  const padded = wrap(first) + ' '.repeat(8 * 1024 * 1024)
  expect(() => decodeJournal(padded + '\n' + padded, 'payload')).toThrow('archive_budget')
  expect(() => auditJournal(fixture.pin, [padded, padded])).toThrow('archive_budget')
})

test('line endings frame raw rows without trimming the final payload', () => {
  expect(decodeJournal(fixture.rows.join('\r\n') + '\r\n', 'raw').map(canonical)).toEqual(
    fixture.rows
  )
  expect(() => decodeJournal(first + ' \n', 'raw')).toThrow('invalid_payload')
  expect(() => decodeJournal(first, 'auto' as never)).toThrow('invalid_payload')
})
