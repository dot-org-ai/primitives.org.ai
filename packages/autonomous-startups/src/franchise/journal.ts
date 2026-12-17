/** A stream belongs to one business, across all releases and changes of staff. */
export interface FranchiseJournal {
  read(stream: string): readonly string[]
  /** Indexed read of the current revision for append-only stores. */
  head?(stream: string): number
  /** Compare and append in one storage operation. Never retry against a newer head. */
  append(stream: string, revision: number, event: string): void
}

/** Accepts DurableObjectStorage.sql directly. */
export interface FranchiseSql {
  exec(query: string, ...bindings: (string | number)[]): Iterable<Record<string, unknown>>
}

export function sqliteJournal(sql: FranchiseSql): FranchiseJournal {
  sql.exec(`CREATE TABLE IF NOT EXISTS franchise_events (
    stream TEXT NOT NULL, revision INTEGER NOT NULL, event TEXT NOT NULL,
    PRIMARY KEY (stream, revision)
  )`)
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
      const history: string[] = []
      for (const row of sql.exec(
        'SELECT revision, event FROM franchise_events WHERE stream = ? ORDER BY revision',
        stream
      )) {
        if (row['revision'] !== history.length + 1 || typeof row['event'] !== 'string')
          throw Error('Broken franchise history')
        history.push(row['event'])
      }
      return history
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
  }
}
