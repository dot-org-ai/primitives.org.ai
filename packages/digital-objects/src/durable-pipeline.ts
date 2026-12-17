import { Buffer } from 'node:buffer'
import {
  canonical,
  routeKey,
  readVersion,
  validateRoute,
  verifyVersion,
  type Route,
  type Version,
} from './durable-contract.js'
import { journalReader } from './journal-reader.js'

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

// Raw archive rows and Pipelines envelopes share the same closed schema set.
// The audit additionally checks a trusted, contiguous single-route interval.
export const { decodeJournal, auditJournal } = journalReader(readVersion)
