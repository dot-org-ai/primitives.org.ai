import type * as SQLite from 'node:sqlite'
import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
import { sqliteJournal } from '../src/franchise/journal.js'

it('fences concurrent writers and refuses to replay a gap in one business', () => {
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof SQLite
  const db = new DatabaseSync(':memory:')
  try {
    const open = () => sqliteJournal({ exec: (sql, ...args) => db.prepare(sql).all(...args) })
    const first = open()
    const second = open()
    first.append('one', 0, 'accepted')
    expect(() => second.append('one', 0, 'conflict')).toThrow(/Stale/)
    expect(() => second.append('two', 1, 'gap')).toThrow(/Stale/)
    second.append('two', 0, 'independent')
    first.append('one', 1, 'paid')
    expect(open().read('one')).toEqual(['accepted', 'paid'])
    db.exec("DELETE FROM franchise_events WHERE stream = 'one' AND revision = 1")
    expect(() => open().read('one')).toThrow(/Broken/)
    expect(open().read('two')).toEqual(['independent'])
  } finally {
    db.close()
  }
})
