/** A stream belongs to one business, across all releases and changes of staff. */
export interface FranchiseJournal {
  read(stream: string): readonly string[]
  /** Indexed read of the current revision for append-only stores. */
  head?(stream: string): number
  /** Compare and append in one storage operation. Never retry against a newer head. */
  append(stream: string, revision: number, event: string): void
  /** Optional. Without it every open replays the full stream. */
  readonly snapshots?: FranchiseSnapshots
}

/**
 * Disposable copies of derived state. Events stay the only record. The organization validates
 * every text against its checksum and history, so a partial or damaged write is harmless.
 */
export interface FranchiseSnapshots {
  /** Events between snapshots. This bounds the events replayed on open. */
  readonly every: number
  /** Stored texts, newest first. */
  read(stream: string): Iterable<string>
  /** Events starting with this revision, inclusive. Empty past the end of the stream. */
  tail(stream: string, from: number): readonly string[]
  /** Store a snapshot after its events. Keep a predecessor until the new text is complete. */
  write(stream: string, revision: number, text: string): void
}

/** Accepts DurableObjectStorage.sql directly. */
export interface FranchiseSql {
  exec(query: string, ...bindings: (string | number)[]): Iterable<Record<string, unknown>>
}

// Durable Object rows hold at most 2 MB. A UTF-16 unit takes at most three bytes.
const PART = 500_000

function parts(text: string) {
  const out: string[] = []
  for (let start = 0; start < text.length; ) {
    let end = start + PART
    // Never separate a surrogate pair. Each half would be stored as a replacement character.
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1]!)) end--
    out.push(text.slice(start, end))
    start = end
  }
  return out
}

/** Reopening reads fewer than `every` events after the newest snapshot, plus the one it binds. */
export function sqliteJournal(sql: FranchiseSql, { every = 256 } = {}): FranchiseJournal {
  if (!Number.isSafeInteger(every) || every < 1) throw Error('Invalid snapshot interval')
  sql.exec(`CREATE TABLE IF NOT EXISTS franchise_events (
    stream TEXT NOT NULL, revision INTEGER NOT NULL, event TEXT NOT NULL,
    PRIMARY KEY (stream, revision)
  )`)
  sql.exec(`CREATE TABLE IF NOT EXISTS franchise_snapshots (
    stream TEXT NOT NULL, revision INTEGER NOT NULL, part INTEGER NOT NULL, text TEXT NOT NULL,
    PRIMARY KEY (stream, revision, part)
  )`)
  function events(stream: string, from: number) {
    const history: string[] = []
    for (const row of sql.exec(
      'SELECT revision, event FROM franchise_events WHERE stream = ? AND revision >= ? ORDER BY revision',
      stream,
      from
    )) {
      if (row['revision'] !== from + history.length || typeof row['event'] !== 'string')
        throw Error('Broken franchise history')
      history.push(row['event'])
    }
    return history
  }
  return {
    head(stream) {
      const [row] = sql.exec(
        'SELECT COALESCE(MAX(revision), 0) AS head FROM franchise_events WHERE stream = ?',
        stream
      )
      const revision = row?.['head']
      if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0)
        throw Error('Invalid franchise head')
      return revision
    },
    read(stream) {
      return events(stream, 1)
    },
    append(stream, revision, event) {
      if (!Number.isSafeInteger(revision + 1) || revision < 0) throw Error('Invalid revision')
      const rows = sql.exec(
        `INSERT INTO franchise_events (stream, revision, event)
           SELECT ?, ?, ?
           WHERE (SELECT COALESCE(MAX(revision), 0) FROM franchise_events WHERE stream = ?) = ?
           RETURNING revision`,
        stream,
        revision + 1,
        event,
        stream,
        revision
      )
      if (Array.from(rows).length !== 1) throw Error('Stale franchise revision')
    },
    snapshots: {
      every,
      tail: events,
      *read(stream) {
        const saved = Array.from(
          sql.exec(
            `SELECT DISTINCT revision FROM franchise_snapshots
               WHERE stream = ? ORDER BY revision DESC`,
            stream
          )
        )
        for (const { revision } of saved) {
          const rows = sql.exec(
            'SELECT text FROM franchise_snapshots WHERE stream = ? AND revision = ? ORDER BY part',
            stream,
            revision as number
          )
          yield Array.from(rows, (row) => String(row['text'])).join('')
        }
      },
      write(stream, revision, text) {
        // Replace damaged parts, or a revision that history never reached.
        sql.exec(
          'DELETE FROM franchise_snapshots WHERE stream = ? AND revision >= ?',
          stream,
          revision
        )
        for (const [part, value] of parts(text).entries())
          sql.exec(
            'INSERT INTO franchise_snapshots (stream, revision, part, text) VALUES (?, ?, ?, ?)',
            stream,
            revision,
            part,
            value
          )
        // The newest text is complete. Keep one predecessor as a second chance.
        sql.exec(
          `DELETE FROM franchise_snapshots WHERE stream = ? AND revision < (
             SELECT MAX(revision) FROM franchise_snapshots WHERE stream = ? AND revision < ?)`,
          stream,
          stream,
          revision
        )
      },
    },
  }
}
