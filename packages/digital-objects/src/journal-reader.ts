import { Buffer } from 'node:buffer'
import { canonical, routeKey, validateHead, ZERO, type Head } from './durable-contract.js'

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

type Framing = 'raw' | 'payload'

function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    // Parser diagnostics can include private data.
    throw Error('invalid_payload')
  }
}

function* payloads(line: string, framing: Framing) {
  if (framing === 'raw') {
    yield line
    return
  }
  const message = parse(line)
  const records = Array.isArray(message) ? message : [message]
  if (!records.length || countFields(line) !== records.length) throw Error('invalid_payload')
  for (const record of records) {
    if (!record || Object.keys(record).length !== 1 || typeof record.payload !== 'string')
      throw Error('invalid_payload')
    yield record.payload as string
  }
}

// Keep schema-specific verification separate from transport and ordering.
// This factory is internal. A caller cannot enable another production schema.
export function journalReader<T extends Head & { prev: string }>(read: (input: unknown) => T) {
  function* rows(files: Iterable<string>, framing: Framing) {
    if (framing !== 'raw' && framing !== 'payload') throw Error('invalid_payload')
    let bytes = 0,
      copies = 0,
      count = 0
    for (const text of files) {
      if (typeof text !== 'string') throw Error('invalid_payload')
      bytes += Buffer.byteLength(text)
      if (++count > 8192 || bytes > 16 * 1024 * 1024) throw Error('archive_budget')
      // CRLF and LF are framing. Do not trim bytes from a canonical raw row.
      const body = framing === 'raw' ? text.replace(/\r?\n$/, '') : text.trimEnd()
      for (const line of body.split(/\r?\n/)) {
        for (const payload of payloads(line, framing)) {
          if (++copies > 32768) throw Error('archive_budget')
          const row = read(parse(payload))
          if (canonical(row) !== payload) throw Error('invalid_payload')
          yield row
        }
      }
    }
  }

  /** Decode a whole NDJSON file or fail. Scope selection and completeness are separate. */
  function decodeJournal(text: string, framing: Framing): T[] {
    return Array.from(rows([text], framing))
  }

  /** Verify an independently pinned interval of private Pipelines files for a single route. */
  function auditJournal(pin: Head, files: Iterable<string>, prior?: Head) {
    validateHead(pin)
    const start = prior ?? { ...pin, seq: '0', digest: ZERO }
    validateHead(start)
    const route = routeKey(pin)
    if (routeKey(start) !== route || BigInt(start.seq) > BigInt(pin.seq))
      throw Error('invalid_interval')
    const positions = new Map<string, T>()
    let copies = 0
    for (const row of rows(files, 'payload')) {
      if (
        routeKey(row) !== route ||
        BigInt(row.seq) <= BigInt(start.seq) ||
        BigInt(row.seq) > BigInt(pin.seq)
      )
        throw Error('outside_interval')
      const seen = positions.get(row.seq)
      if (seen && seen.digest !== row.digest) throw Error('conflicting_replay')
      positions.set(row.seq, row)
      copies++
    }
    let previous = start
    while (previous.seq !== pin.seq) {
      const next = (BigInt(previous.seq) + 1n).toString()
      const row = positions.get(next)
      if (!row) return { complete: false as const, missing: next }
      if (row.prev !== previous.digest) throw Error('broken_chain')
      previous = row
    }
    if (previous.digest !== pin.digest) throw Error('pin_mismatch')
    return { complete: true as const, unique: positions.size, duplicates: copies - positions.size }
  }

  return { decodeJournal, auditJournal }
}
