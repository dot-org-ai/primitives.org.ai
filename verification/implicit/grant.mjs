import table from './grant-table.json' with { type: 'json' }

export function prepareLedger(db, { tenant, payment }) {
  if (![tenant, payment].every((value) => typeof value === 'string' && /^[\w-]{1,64}$/.test(value)))
    throw Error('Invalid key')
  db.exec('PRAGMA busy_timeout=5000')
  db.exec(
    'CREATE TABLE IF NOT EXISTS grants (tenant TEXT, payment TEXT, PRIMARY KEY (tenant,payment)) STRICT, WITHOUT ROWID'
  )
}

// Index in order of authority for this tenant, settled payment, existing grant.
export function grant(db, { tenant, payment, actorTenant, authorized, settled }, beforeCommit) {
  prepareLedger(db, { tenant, payment })
  db.exec('BEGIN IMMEDIATE')
  try {
    const permitted = authorized === true && actorTenant === tenant
    const prior = db
      .prepare('SELECT 1 FROM grants WHERE tenant=? AND payment=?')
      .get(tenant, payment)
    const key = [permitted, settled === true, !!prior].map(Number).join('')
    const status = table[key]
    if (status === 'insert') {
      db.prepare('INSERT INTO grants (tenant,payment) VALUES (?,?)').run(tenant, payment)
    } else if (status !== 'deny' && status !== 'reuse') throw Error('Invalid grant decision')
    beforeCommit?.()
    db.exec('COMMIT')
    return status === 'deny' ? { status } : { status, receipt: { tenant, payment } }
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
