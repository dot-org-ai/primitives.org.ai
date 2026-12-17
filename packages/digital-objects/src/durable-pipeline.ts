import { Buffer } from 'node:buffer'
import {
  canonical,
  routeKey,
  validateHead,
  validateRoute,
  verifyVersion,
  ZERO,
  type Head,
  type Route,
  type Version,
} from './durable-contract.js'

/** A private, single-string-column stream. Delivery must reject on failure. */
export interface JournalStream {
  send(records: { payload: string }[]): Promise<void>
}

/** Inject this instead of a native binding when managed egress is explicitly enabled. */
export function basinStream(
  streamId: string,
  token: string,
  request: typeof fetch = fetch
): JournalStream {
  if (
    typeof streamId !== 'string' ||
    !/^[a-z0-9][a-z0-9-]{0,62}$/i.test(streamId) ||
    typeof token !== 'string' ||
    !token ||
    /\s/.test(token)
  )
    throw Error('invalid_stream_configuration')
  const url = 'https://' + streamId + '.ingest.cloudflare.com'
  return {
    async send(records) {
      const response = await request(url, {
        method: 'POST',
        redirect: 'error',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(records),
      })
      if (!response.ok) throw Error('stream_rejected_' + response.status)
    },
  }
}

/** Use from DurableOwner.deliver. Never infer an audit or publication from this promise. */
export async function sendJournal(stream: JournalStream, route: Route, batch: readonly Version[]) {
  validateRoute(route)
  if (!Array.isArray(batch) || !batch.length || batch.length > 1000)
    throw Error('invalid_journal_batch')
  const records = Array.from(batch, (row, i) => {
    if (!row) throw Error('invalid_journal_batch')
    verifyVersion(row)
    const prior = batch[i - 1]
    if (
      routeKey(row) !== routeKey(route) ||
      (prior && (row.prev !== prior.digest || BigInt(row.seq) !== BigInt(prior.seq) + 1n))
    )
      throw Error('invalid_journal_batch')
    return { payload: canonical(row) }
  })
  if (Buffer.byteLength(JSON.stringify(records)) > 5_000_000) throw Error('stream_batch_budget')
  const handoff = stream.send(records)
  if (!handoff || typeof handoff.then !== 'function') throw Error('unconfirmed_handoff')
  await handoff
}

// The wire format permits exactly one string column per record. JSON.parse
// alone would silently coalesce duplicate keys, including escaped spellings.
function countFields(line: string) {
  let quoted = false,
    fields = 0
  for (let i = 0; i < line.length; i++) {
    if (quoted && line[i] === '\\') i++
    else if (line[i] === '"') quoted = !quoted
    else if (!quoted && line[i] === ':') fields++
  }
  return fields
}

/**
 * Check an independently collected, decompressed R2 interval for one route.
 * prior and pin must come from trusted sources outside the submitted files.
 * Accept exact retries and reordered records. Refuse ambiguous or mixed cuts.
 */
export function auditJournal(pin: Head, files: Iterable<string>, prior?: Head) {
  validateHead(pin)
  const start = prior ?? { ...pin, seq: '0', digest: ZERO }
  validateHead(start)
  const route = routeKey(pin)
  if (routeKey(start) !== route || BigInt(start.seq) > BigInt(pin.seq))
    throw Error('invalid_interval')
  const rows = new Map<string, Version>()
  let bytes = 0,
    copies = 0,
    count = 0
  for (const text of files) {
    bytes += Buffer.byteLength(text)
    if (++count > 8192 || bytes > 16 * 1024 * 1024) throw Error('archive_budget')
    for (const line of text.trimEnd().split('\n')) {
      const message: unknown = JSON.parse(line)
      const records = Array.isArray(message) ? message : [message]
      if (!records.length || countFields(line) !== records.length) throw Error('invalid_payload')
      for (const record of records) {
        if (++copies > 32768) throw Error('archive_budget')
        if (!record || Object.keys(record).length !== 1 || typeof record.payload !== 'string')
          throw Error('invalid_payload')
        const row: Version = JSON.parse(record.payload)
        verifyVersion(row)
        if (canonical(row) !== record.payload) throw Error('invalid_payload')
        if (
          routeKey(row) !== route ||
          BigInt(row.seq) <= BigInt(start.seq) ||
          BigInt(row.seq) > BigInt(pin.seq)
        )
          throw Error('outside_interval')
        const seen = rows.get(row.seq)
        if (seen && seen.digest !== row.digest) throw Error('conflicting_replay')
        rows.set(row.seq, row)
      }
    }
  }
  let previous = start
  while (previous.seq !== pin.seq) {
    const next = (BigInt(previous.seq) + 1n).toString()
    const row = rows.get(next)
    if (!row) return { complete: false as const, missing: next }
    if (row.prev !== previous.digest) throw Error('broken_chain')
    previous = row
  }
  if (previous.digest !== pin.digest) throw Error('pin_mismatch')
  return { complete: true as const, unique: rows.size, duplicates: copies - rows.size }
}
