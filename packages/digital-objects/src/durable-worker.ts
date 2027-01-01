import { DurableObject } from 'cloudflare:workers'
import { Buffer } from 'node:buffer'
import { isTooLarge } from './scope.js'
import { headAt, validDeltas, validDocument, validKey, validLabel, validSequence, validText } from './durable-values.js'
import {
  canonical, readVersion, routeKey, scopeKey, sealVersion, sha256, validateHead, validateRoute, verifyReceiptPage, ZERO,
  type Command, type Delta, type Head, type OwnerReceipt, type ReceiptPage, type Route, type Version,
} from './durable-contract.js'

export type OwnerOperation = 'read' | 'write' | 'ack' | 'deliver'

export type { OwnerReceipt, ReceiptPage } from './durable-contract.js'

/** Decimal text preserves UInt64 positions through SQLite and Worker RPC. */
function position(seq: string): string {
  if (!validSequence(seq)) throw Error('invalid_cursor')
  return seq.padStart(20, '0')
}

function seqOf(position: string): string {
  return BigInt(position).toString()
}

function validateCommand(cmd: Command): void {
  if (!cmd || !validKey(cmd.key) || ![cmd.act, cmd.actor, cmd.type, cmd.id, cmd.event].every(validLabel) ||
      !validText(cmd.session) || !Number.isInteger(cmd.step) || cmd.step < 0 || cmd.step > 65535 ||
      (cmd.content !== undefined && !validText(cmd.content)) ||
      (cmd.deleted !== undefined && cmd.deleted !== 0 && cmd.deleted !== 1) ||
      (cmd.rels !== undefined && !Array.isArray(cmd.rels))) throw Error('invalid_command')
  if (cmd.expected !== undefined) position(cmd.expected)
  if (cmd.data !== undefined && !validDocument(cmd.data)) throw Error('invalid_command')
  if (cmd.reserve !== undefined && (!cmd.reserve || !validLabel(cmd.reserve.order) ||
      cmd.data !== undefined || cmd.rels !== undefined || cmd.content !== undefined || cmd.deleted)) {
    throw Error('invalid_reservation')
  }
  if (cmd.rels && !validDeltas(cmd.rels, cmd.deleted)) throw Error('invalid_command')
}

type StateRow = {
  route: string
  fenced: number
  delivered: string
  audited: string
  published: string
  failures: number
}

type Progress = 'delivered' | 'audited' | 'published'

const orderSchema = `(
  type TEXT NOT NULL, id TEXT NOT NULL, order_id TEXT NOT NULL, PRIMARY KEY(type,id,order_id)
) WITHOUT ROWID`

// Only issuing a print advances the floor. A refill or relink can temporarily
// raise next without consuming the intervening print numbers.
function printFloor(prior: number | undefined, next: number, issued: number): number {
  if (prior === -1 || next < (prior ?? 0) + issued) throw Error('reservation_conflict')
  return issued ? next : prior ?? 0
}

/**
 * Wake-local counts from real cursors, including failed transaction attempts.
 * These operations already materialize bounded results. Drain each cursor
 * before sampling, including RETURNING and the last row of a range scan.
 */
export class MeteredSql {
  #storage: SqlStorage
  #counts = { statements: 0, errors: 0, rowsRead: 0, rowsWritten: 0 }
  readonly since = Date.now()
  readonly instance = crypto.randomUUID()

  constructor(storage: SqlStorage) { this.#storage = storage }

  exec<T extends Record<string, SqlStorageValue>>(query: string, ...bindings: SqlStorageValue[]) {
    this.#counts.statements++
    let cursor: SqlStorageCursor<T> | undefined
    try {
      cursor = this.#storage.exec<T>(query, ...bindings)
      const rows = cursor.toArray()
      return {
        toArray: () => rows,
        one() {
          if (rows.length !== 1) throw Error('expected_one_row')
          return rows[0]!
        },
      }
    } catch (error) {
      this.#counts.errors++
      throw error
    } finally {
      if (cursor) {
        this.#counts.rowsRead += cursor.rowsRead
        this.#counts.rowsWritten += cursor.rowsWritten
      }
    }
  }

  snapshot() {
    return { since: this.since, instance: this.instance, ...this.#counts, databaseBytes: this.#storage.databaseSize }
  }
}

/**
 * One deliberately immutable route per physical SQLite DO. Bind only to trusted
 * gateway and reconciler Workers. Each operation needs a current external grant,
 * including retries, reads and alarms. The journal doubles as the durable outbox:
 * only its suffix beyond min(audited, published) consumes backlog credit.
 */
export class DurableOwner<Env = unknown> extends DurableObject<Env> {
  #sql: MeteredSql
  #claimsReady = false
  #usage = {
    sample: 0, grants: 0, attempts: 0, failures: 0, commits: 0, replays: 0, peakPending: 0,
    intentBytes: 0, versionBytes: 0, receiptBytes: 0, linkChanges: 0,
    historyReads: 0, historyRows: 0, alarms: 0, sends: 0, sendRows: 0, sendErrors: 0,
  }

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.#sql = new MeteredSql(ctx.storage.sql)
    this.#sql.exec(`
      CREATE TABLE IF NOT EXISTS owner_state (
        singleton INTEGER PRIMARY KEY CHECK(singleton=1), route TEXT NOT NULL,
        fenced INTEGER NOT NULL DEFAULT 0, failures INTEGER NOT NULL DEFAULT 0,
        delivered TEXT NOT NULL, audited TEXT NOT NULL, published TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS owner_versions (
        pos TEXT PRIMARY KEY, digest TEXT NOT NULL, version TEXT NOT NULL,
        act TEXT NOT NULL, step INTEGER NOT NULL, idem TEXT NOT NULL, receipt TEXT NOT NULL,
        UNIQUE(act, step), UNIQUE(idem, step)
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS owner_docs (
        type TEXT NOT NULL, id TEXT NOT NULL, pos TEXT NOT NULL, PRIMARY KEY(type,id)
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS owner_links (
        type TEXT NOT NULL, id TEXT NOT NULL, verb TEXT NOT NULL, ref TEXT NOT NULL,
        PRIMARY KEY(type,id,verb,ref)
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS owner_print_floors (
        type TEXT NOT NULL, id TEXT NOT NULL, next INTEGER NOT NULL, PRIMARY KEY(type,id)
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS owner_claim_migration (
        singleton INTEGER PRIMARY KEY CHECK(singleton=1), pos TEXT NOT NULL, done INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS owner_orders ${orderSchema};
    `)
  }

  protected get backlogCap(): number { return 10_000 }
  /** Override only for a gateway that verifies the entire batch up front. */
  protected get maxBatchSize(): number { return 0 }
  protected get alarmDelayMs(): number { return 1000 }
  protected get deliveryBatchSize(): number { return 100 }

  /** Resolve an external route and policy. An old local SQLite image alone cannot grant authority. */
  protected async authorize(_route: Route, _op: OwnerOperation): Promise<void> {
    throw Error('forbidden')
  }

  /**
   * Check the independent registry's acknowledged prefix after each external
   * grant. A reverted SQLite image can have the right route and epoch while
   * lacking a previously accepted receipt. Match the exact historical row,
   * even when the local log has advanced beyond it. This check cannot grant
   * access or unfreeze a writer. A lost fence response may be retried.
   */
  protected checkCommittedFloor(route: Route, floor: Head | null): void {
    try {
      validateRoute(route)
      const state = this.#check(route, true)
      if (floor === null) return
      validateHead(floor)
      if (routeKey(route) !== routeKey(floor) || (floor.seq !== '0' && !state) ||
          this.#position(route, position(floor.seq)).digest !== floor.digest) throw Error('invalid_head')
    } catch {
      throw Error('owner_rollback')
    }
  }

  /** Optional binding. A successful send advances delivery only. */
  protected deliver?(route: Route, batch: Version[]): Promise<void>

  /** Synchronous transaction extension point. Throwing here aborts all changes. */
  protected beforeCommit(_row: Version): void {}

  #state(): StateRow | undefined {
    return this.#sql.exec<StateRow>('SELECT * FROM owner_state WHERE singleton=1').toArray()[0]
  }

  #init(route: Route) {
    const zero = position('0')
    this.#sql.exec(
      'INSERT INTO owner_state(singleton,route,delivered,audited,published) VALUES(1,?,?,?,?)',
      JSON.stringify(route), zero, zero, zero
    )
  }

  #check(route: Route, allowFenced = false): StateRow | undefined {
    const state = this.#state()
    if (route.obj !== this.ctx.id.toString() || (!allowFenced && state?.fenced) ||
        (state && routeKey(JSON.parse(state.route)) !== routeKey(route))) throw Error('fenced')
    return state
  }

  async #grant(route: Route, op: OwnerOperation): Promise<void> {
    validateRoute(route)
    this.#check(route)
    this.#usage.grants++
    await this.authorize(route, op)
    this.#check(route)
  }

  #head(route: Route): Head {
    const row = this.#sql.exec<{ pos: string, digest: string }>(
      'SELECT pos,digest FROM owner_versions ORDER BY pos DESC LIMIT 1'
    ).toArray()[0]
    return row ? headAt(route, seqOf(row.pos), row.digest) : headAt(route, '0', ZERO)
  }

  #position(route: Route, pos = position('0')): Head {
    if (pos === position('0')) return headAt(route, '0', ZERO)
    const row = this.#sql.exec<{ digest: string }>(
      'SELECT digest FROM owner_versions WHERE pos=?', pos
    ).toArray()[0]
    if (!row) throw Error('invalid_head')
    return headAt(route, seqOf(pos), row.digest)
  }

  #pending(head: Head, state?: StateRow): number {
    if (!state) return 0
    const released = state.audited < state.published ? state.audited : state.published
    return Number(BigInt(head.seq) - BigInt(released))
  }

  #get(type: string, id: string): Version | null {
    if (!validKey(type) || !validKey(id)) throw Error('invalid_command')
    const doc = this.#sql.exec<{ version: string }>(
      'SELECT version FROM owner_docs JOIN owner_versions USING(pos) WHERE type=? AND id=?', type, id
    ).toArray()[0]
    return doc ? readVersion(JSON.parse(doc.version)) : null
  }

  #links(type: string, id: string): Delta[] {
    if (!validKey(type) || !validKey(id)) throw Error('invalid_command')
    return this.#sql.exec<{ verb: string, ref: string }>(
      'SELECT verb,ref FROM owner_links WHERE type=? AND id=? ORDER BY verb,ref', type, id
    ).toArray().map(({ verb, ref }) => ({ verb, ref, deleted: 0 }))
  }

  // Probe UTF-8 lengths in short runs before loading any bodies. Receipt
  // exports are pinned and must also fit their matching history in one page.
  #pageEnd(start: string, limit: number, stop?: string): string {
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw Error('invalid_cursor')
    let cursor = start
    let count = 0
    let bytes = 2 // JSON array brackets
    while (count < limit && cursor !== stop) {
      const take = Math.min(32, limit - count)
      type Size = { pos: string, bytes: number }
      const sizes = stop === undefined
        ? this.#sql.exec<Size>(
            'SELECT pos,length(CAST(version AS BLOB)) AS bytes FROM owner_versions WHERE pos>? ORDER BY pos LIMIT ?',
            cursor, take
          ).toArray()
        : this.#sql.exec<Size>(
            `SELECT pos,length(CAST(version AS BLOB))+length(CAST(receipt AS BLOB))+
                length(CAST(act AS BLOB))+length(CAST(idem AS BLOB))+length(CAST(digest AS BLOB)) AS bytes
             FROM owner_versions WHERE pos>? AND pos<=? ORDER BY pos LIMIT ?`, cursor, stop, take
          ).toArray()
      for (const row of sizes) {
        if (BigInt(row.pos) !== BigInt(cursor) + 1n) {
          throw Error(stop === undefined ? 'journal_history_gap' : 'invalid_receipt_evidence')
        }
        bytes += row.bytes + (count || stop !== undefined ? 1 : 0)
        if (bytes > 2 << 20) {
          if (!count) throw Error(stop === undefined ? 'journal_page_budget' : 'receipt_page_budget')
          return cursor
        }
        cursor = row.pos
        count++
      }
      if (sizes.length < take) {
        if (stop !== undefined && cursor !== stop) throw Error('invalid_receipt_evidence')
        break
      }
    }
    return cursor
  }

  #history(route: Route, after: string, limit: number): Version[] {
    const start = position(after)
    const cursor = this.#pageEnd(start, limit)
    const rows = cursor !== start ? this.#sql.exec<{ pos: string, digest: string, version: string }>(
      'SELECT pos,digest,version FROM owner_versions WHERE pos>? AND pos<=? ORDER BY pos', start, cursor
    ).toArray() : []
    this.#usage.historyReads++
    this.#usage.historyRows += rows.length
    if (!rows.length) return []
    // Check the start of the page as well as links inside it. A valid
    // singleton suffix must not allow sweep() to jump a lost position.
    let previous = this.#position(route, start)
    const expectedRoute = routeKey(route)
    return rows.map(({ pos, digest, version }) => {
      const row = readVersion(JSON.parse(version))
      if (row.seq !== seqOf(pos) || row.digest !== digest || row.prev !== previous.digest ||
          routeKey(row) !== expectedRoute) throw Error('broken_chain')
      previous = row
      return row
    })
  }

  async head(route: Route): Promise<Head> {
    await this.#grant(route, 'read')
    return this.#head(route)
  }

  /** Returns the latest immutable version, including tombstones and the deltas of that change. */
  async get(route: Route, type: string, id: string): Promise<Version | null> {
    await this.#grant(route, 'read')
    return this.#get(type, id)
  }

  /** The gateway must verify each key belongs to this owner before dispatch.
   * Read the head and every row synchronously after a single read grant.
   * Preserve the caller's ordering, including duplicates, tombstones and misses. */
  async getMany(route: Route, keys: { type: string, id: string }[]): Promise<{
    committed: Head, rows: (Version | null)[]
  }> {
    const maximum = this.maxBatchSize
    if (!Number.isInteger(maximum) || maximum <= 0) throw Error('batch_disabled')
    if (!Array.isArray(keys) || !keys.length || keys.length > Math.min(maximum, 64)) throw Error('invalid_batch')
    const requested = Array.from(keys, key => {
      if (!key || !validLabel(key.type) || !validLabel(key.id) ||
          Object.keys(key).sort().join(',') !== 'id,type') throw Error('invalid_batch')
      return { type: key.type, id: key.id }
    })
    await this.#grant(route, 'read')
    const committed = this.#head(route)
    let bytes = Buffer.byteLength(JSON.stringify({ committed, rows: [] }))
    const rows = requested.map(({ type, id }, i) => {
      const row = this.#get(type, id)
      bytes += Buffer.byteLength(JSON.stringify(row)) + (i ? 1 : 0)
      if (bytes > 1 << 20) throw Error('batch_too_large')
      return row
    })
    return { committed, rows }
  }

  async links(route: Route, type: string, id: string): Promise<Delta[]> {
    await this.#grant(route, 'read')
    return this.#links(type, id)
  }

  async history(route: Route, after = '0', limit = 100): Promise<Version[]> {
    await this.#grant(route, 'read')
    return this.#history(route, after, limit)
  }

  /**
   * Read-only evidence for a trusted operator. Pin each page to an exact
   * committed position even as later writes arrive. A retired route cannot
   * use this method. Export before permanently fencing the physical owner.
   */
  async receiptPage(route: Route, pin: Head, after = '0', limit = 100): Promise<ReceiptPage> {
    await this.#grant(route, 'read')
    if (!pin) throw Error('invalid_head')
    validateHead(pin)
    if (routeKey(pin) !== routeKey(route)) throw Error('invalid_head')
    const start = position(after)
    const stop = position(pin.seq)
    if (start > stop) throw Error('invalid_cursor')
    const target = this.#position(route, stop)
    if (target.digest !== pin.digest) throw Error('invalid_head')
    const previous = this.#position(route, start)
    const cursor = this.#pageEnd(start, limit, stop)
    const rows = cursor !== start ? this.#sql.exec<{
      digest: string, version: string, receipt: string, act: string, step: number, idem: string
    }>(
      'SELECT digest,version,receipt,act,step,idem FROM owner_versions WHERE pos>? AND pos<=? ORDER BY pos',
      start, cursor
    ).toArray() : []
    const receipts: OwnerReceipt[] = []
    const versions: Version[] = []
    try {
      for (const row of rows) {
        const receipt: OwnerReceipt = JSON.parse(row.receipt)
        if (receipt.digest !== row.digest || receipt.act !== row.act || receipt.step !== row.step ||
            receipt.key !== row.idem) throw Error('invalid_receipt_evidence')
        receipts.push(receipt)
        versions.push(JSON.parse(row.version))
      }
      const payload = { pin: target, after, next: cursor === stop ? null : seqOf(cursor), receipts }
      const page = { ...payload, evidenceHash: sha256(canonical(payload)) }
      verifyReceiptPage(page, target, previous, versions)
      return page
    } catch {
      // Neither malformed bodies nor parse errors may escape into diagnostics.
      throw Error('invalid_receipt_evidence')
    }
  }

  async inspect(route: Route) {
    await this.#grant(route, 'read')
    const state = this.#state()
    return this.#inspect(route, state)
  }

  #inspect(route: Route, state?: StateRow) {
    const committed = this.#head(route)
    return {
      committed,
      delivered: this.#position(route, state?.delivered),
      audited: this.#position(route, state?.audited),
      published: this.#position(route, state?.published),
      receipts: this.#sql.exec<{ n: number }>('SELECT count(*) AS n FROM owner_versions').one().n,
      pending: this.#pending(committed, state),
    }
  }

  /** Private operator sample. No alarm, SQL write, or document data in the response. */
  async telemetry(route: Route) {
    await this.#grant(route, 'read')
    const state = this.#state()
    const status = this.#inspect(route, state)
    const { pending, committed } = status
    // Sequence order identifies the oldest unreleased change. A successful
    // send without both contiguous proofs must not reset its age.
    const first = BigInt(committed.seq) - BigInt(pending) + 1n
    const oldestPendingAt = pending ? this.#sql.exec<{ ts: number }>(
      "SELECT json_extract(version,'$.ts') AS ts FROM owner_versions WHERE pos=?", position(first.toString())
    ).one().ts : null
    const seen = Date.now()
    this.#usage.sample++
    this.#usage.peakPending = Math.max(this.#usage.peakPending, pending)
    return {
      seen, ...status, backlogCap: this.backlogCap, oldestPendingAt,
      oldestPendingMs: oldestPendingAt === null ? 0 : Math.max(0, seen - oldestPendingAt),
      deliveryFailures: state?.failures ?? 0, sql: this.#sql.snapshot(), usage: { ...this.#usage },
    }
  }

  #counters(data: string) {
    const { remaining, next } = JSON.parse(data)
    if (!Number.isSafeInteger(remaining) || remaining < 0 || !Number.isSafeInteger(next) ||
        next < 0) throw Error('invalid_reservation')
    // SQLite updates only these fields without rounding unrelated large numbers.
    // Reject duplicate or non-canonical counter keys that SQLite would update ambiguously.
    const counters = this.#sql.exec<{ key: string, value: number }>(
      "SELECT key,value FROM json_each(?) WHERE key IN ('remaining','next')", data
    ).toArray()
    if (counters.length !== 2 || !counters.some(c => c.key === 'remaining' && c.value === remaining) ||
        !counters.some(c => c.key === 'next' && c.value === next)) throw Error('invalid_reservation')
    return { remaining: remaining as number, next: next as number }
  }

  /**
   * Before fencing for a logical restore, check the selected journal against
   * an empty replacement's claim ledger. The caller authenticates the archived
   * versions and chain. This read-only RPC never consults or changes local
   * claims. Reuse SQLite's duplicate-key handling from the real write path.
   */
  async assertClaimReplay(route: Route, rows: Version[]): Promise<void> {
    await this.#grant(route, 'read')
    if (!Array.isArray(rows) || rows.length > 1000 || Buffer.byteLength(JSON.stringify(rows)) > 2 << 20) {
      throw Error('restore_budget')
    }
    const claims = new Map<string, { orders: Set<string>, floor?: number }>()
    for (const row of rows) {
      readVersion(row)
      if (scopeKey(row) !== scopeKey(route) || row.owner !== route.owner) throw Error('invalid_recovery_journal')
      // All nondeleted versions are staged as explicit imports, even a
      // metadata edit inheriting the same counters. Tombstones retain claims.
      if (row.deleted) continue
      const record = JSON.stringify([row.type, row.id])
      let ledger = claims.get(record)
      let added = 0
      for (const link of row.rels) {
        if (link.deleted || link.verb !== 'reservedBy') continue
        if (!ledger) {
          ledger = { orders: new Set() }
          claims.set(record, ledger)
        }
        if (!ledger.orders.has(link.ref)) {
          ledger.orders.add(link.ref)
          added++
        }
      }
      if (!ledger) continue
      try {
        const { next } = this.#counters(row.data)
        ledger.floor = printFloor(ledger.floor, next, added)
      } catch (error) {
        if (error instanceof Error && ['invalid_reservation', 'reservation_conflict'].includes(error.message)) {
          throw Error('reservation_requires_reconciliation')
        }
        throw error
      }
    }
  }

  #floor(type: string, id: string) {
    return this.#sql.exec<{ next: number }>(
      'SELECT next FROM owner_print_floors WHERE type=? AND id=?', type, id
    ).toArray()[0]?.next
  }

  #setFloor(type: string, id: string, next: number) {
    this.#sql.exec(
      'INSERT OR REPLACE INTO owner_print_floors(type,id,next) VALUES(?,?,?)', type, id, next
    )
  }

  // Upgrade prior SQLite owners a bounded page at a time. Only an authorized
  // mutation can drive this cursor. Reads of historical versions stay available.
  // The progress row and all its claims commit together, before any new write.
  #migrateClaims() {
    const done = this.ctx.storage.transactionSync(() => {
      const progress = this.#sql.exec<{ pos: string, done: number, orders_pos?: string }>(
        'SELECT * FROM owner_claim_migration WHERE singleton=1'
      ).toArray()[0]
      if (progress?.done) return true
      // An older, interrupted migration recorded only the floor checkpoint.
      // Rebuild its order set in bounded pages without reapplying any sales.
      let pos = progress?.orders_pos ?? position('0')
      const rows = this.#sql.exec<{ pos: string, bytes: number }>(
        `SELECT pos,length(CAST(version AS BLOB))+length(CAST(receipt AS BLOB)) AS bytes
         FROM owner_versions WHERE pos>? ORDER BY pos LIMIT 64`, pos
      ).toArray()
      // The legacy index may already contain orders from later pages. Track
      // first appearances in journal order, committing this set with the cursor.
      if (rows.length) this.#sql.exec(`CREATE TABLE IF NOT EXISTS owner_migration_orders ${orderSchema}`)
      let bytes = 0
      for (const row of rows) {
        if (bytes && bytes + row.bytes > 1 << 20) break
        if (BigInt(row.pos) !== BigInt(pos) + 1n) throw Error('reservation_history_gap')
        bytes += row.bytes
        pos = row.pos
        const body = this.#sql.exec<{ version: string, receipt: string }>(
          'SELECT version,receipt FROM owner_versions WHERE pos=?', pos
        ).one()
        const version = readVersion(JSON.parse(body.version))
        const receipt: OwnerReceipt = JSON.parse(body.receipt)
        const links = version.rels.filter(link => !link.deleted && link.verb === 'reservedBy')
        const sale = 'print' in receipt.result ? receipt.result : undefined
        if (!links.length && !sale) continue
        const { type, id } = version
        let added = 0
        for (const link of links) {
          this.#claimOrder(type, id, link.ref)
          added += this.#sql.exec(
            'INSERT OR IGNORE INTO owner_migration_orders(type,id,order_id) VALUES(?,?,?) RETURNING order_id',
            type, id, link.ref
          ).toArray().length
        }
        if (progress && pos <= progress.pos) continue
        const prior = this.#floor(type, id)
        // Old owners may already have the order for a sale. Its receipt
        // still consumes a print. Re-linking a known order consumes none.
        let floor: number
        try {
          const { next } = this.#counters(version.data)
          floor = printFloor(prior, next, sale ? 1 : added)
          if (next < links.length || (sale && (next !== sale.print + 1 ||
              links.length !== 1 || links[0]!.ref !== sale.order))) floor = -1
        } catch (error) {
          // Quarantine inconsistent records without blocking unrelated writes.
          if (!(error instanceof Error) ||
              !['invalid_reservation', 'reservation_conflict'].includes(error.message)) throw error
          floor = -1
        }
        if (floor !== prior) this.#setFloor(type, id, floor)
      }
      const more = this.#sql.exec('SELECT 1 FROM owner_versions WHERE pos>? LIMIT 1', pos).toArray().length
      if (more) {
        if (!progress?.orders_pos) this.#sql.exec('ALTER TABLE owner_claim_migration ADD COLUMN orders_pos TEXT')
        const floors = progress && progress.pos > pos ? progress.pos : pos
        this.#sql.exec('INSERT OR REPLACE INTO owner_claim_migration(singleton,pos,done,orders_pos) VALUES(1,?,0,?)',
          floors, pos)
      } else {
        if (rows.length) this.#sql.exec('DROP TABLE owner_migration_orders')
        this.#sql.exec('INSERT OR REPLACE INTO owner_claim_migration(singleton,pos,done) VALUES(1,?,1)', pos)
      }
      return !more
    })
    if (!done) throw Error('reservation_migration_pending')
    this.#claimsReady = true
  }

  #claimOrder(type: string, id: string, order: string): number {
    return this.#sql.exec(
      'INSERT OR IGNORE INTO owner_orders(type,id,order_id) VALUES(?,?,?) RETURNING order_id',
      type, id, order
    ).toArray().length
  }

  #reservation(previous: Version, order: string) {
    const { remaining, next } = this.#counters(previous.data)
    if (next === Number.MAX_SAFE_INTEGER) throw Error('invalid_reservation')
    if (!remaining) throw Error('sold_out')
    const { data } = this.#sql.exec<{ data: string }>(
      "SELECT json_set(?, '$.remaining', ?, '$.next', ?) AS data", previous.data, remaining - 1, next + 1
    ).one()
    const changed = JSON.parse(data)
    if (changed.remaining !== remaining - 1 || changed.next !== next + 1) throw Error('invalid_reservation')
    if (!this.#claimOrder(previous.type, previous.id, order)) throw Error('order_conflict')
    return {
      data,
      rels: [{ verb: 'reservedBy', ref: order, deleted: 0 as const }],
      result: { order, print: next },
    }
  }

  async mutate(route: Route, cmd: Command): Promise<OwnerReceipt> {
    return (await this.#write(route, [cmd], false))[0]!
  }

  /** One private grant and one synchronous commit. The gateway must verify
   * the authenticated actor, write permission and record routing for every
   * command. Existing single-row receipts can be replayed in any batch. */
  async mutateBatch(route: Route, commands: Command[], generation: number): Promise<OwnerReceipt[]> {
    const maximum = this.maxBatchSize
    if (!Number.isInteger(maximum) || maximum <= 0) throw Error('batch_disabled')
    if (!Array.isArray(commands) || !commands.length || commands.length > Math.min(maximum, 64)) {
      throw Error('invalid_batch')
    }
    if (generation !== route.gen) throw Error('stale_generation')
    return this.#write(route, commands, true)
  }

  async #write(route: Route, commands: Command[], bounded: boolean) {
    this.#usage.attempts += commands.length
    try {
      return await this.#commit(route, commands, bounded)
    } catch (error) {
      this.#usage.failures += commands.length
      throw error
    }
  }

  async #commit(route: Route, commands: Command[], bounded: boolean) {
    await this.#grant(route, 'write')
    if (bounded && Buffer.byteLength(JSON.stringify(commands)) > 512 << 10) throw Error('batch_too_large')
    const prepared = Array.from(commands, cmd => {
      validateCommand(cmd)
      if (bounded && (cmd.actor !== commands[0]!.actor || cmd.session !== commands[0]!.session)) {
        throw Error('mixed_batch_identity')
      }
      // Sessions rotate while retries are outstanding. The authenticated actor
      // remains part of the input and the original session stays in history.
      const { session: _session, ...intent } = cmd
      const encoded = canonical(intent)
      this.#usage.intentBytes += Buffer.byteLength(encoded)
      return { cmd, intent, inputHash: sha256(encoded) }
    })
    if (!this.#claimsReady) this.#migrateClaims()
    // Arm before the write. A rollback may cause an idle wakeup. A committed
    // row cannot be stranded between the SQLite commit and alarm registration.
    if (this.deliver && await this.ctx.storage.getAlarm() === null) {
      await this.ctx.storage.setAlarm(Date.now() + this.alarmDelayMs)
    }
    const changes: Version[] = []
    let versionBytes = 0, receiptBytes = 0, links = 0, pending = 0
    const result = this.ctx.storage.transactionSync(() => {
      const state = this.#check(route)
      const latest = new Map<string, Version>()
      let head: Head | undefined
      const receipts = prepared.map(({ cmd, intent, inputHash }) => {
        const { act, step, key, type, id, event, actor, session } = cmd
        const prior = this.#sql.exec<{ receipt: string, pos: string }>(
          'SELECT receipt,pos FROM owner_versions WHERE (act=? AND step=?) OR (idem=? AND step=?)',
          act, step, key, step
        ).toArray()[0]
        if (prior) {
          const receipt: OwnerReceipt = JSON.parse(prior.receipt)
          // Only old preview hashes need to load the original session. A
          // matching receipt avoids loading an arbitrarily large document.
          if (receipt.inputHash !== inputHash) {
            const { version } = this.#sql.exec<{ version: string }>(
              'SELECT version FROM owner_versions WHERE pos=?', prior.pos
            ).one()
            if (receipt.inputHash !== sha256(canonical({ ...intent, session: readVersion(JSON.parse(version)).session }))) {
              throw Error('idempotency_conflict')
            }
          }
          return receipt
        }
        if (!head) {
          head = this.#head(route)
          pending = this.#pending(head, state)
        }
        const expected = cmd.expectedHead
        if (expected !== undefined && (!expected || routeKey(expected) !== routeKey(route) ||
            expected.seq !== head.seq || expected.digest !== head.digest)) throw Error('head_conflict')
        if (pending >= this.backlogCap) throw Error('backlog_full')
        const record = JSON.stringify([type, id])
        const prev = latest.get(record) ?? this.#get(type, id)
        if (cmd.expected !== undefined && cmd.expected !== (prev?.seq ?? '0')) throw Error('version_conflict')
        const live = prev && !prev.deleted ? prev : null
        const deleted = cmd.deleted ?? 0
        if (!live && (cmd.data === undefined || deleted || cmd.reserve)) throw Error('not_found')
        const sale = cmd.reserve && live ? this.#reservation(live, cmd.reserve.order) : undefined
        const rels = deleted
          ? this.#links(type, id).map(link => ({ ...link, deleted: 1 as const }))
          : sale?.rels ?? cmd.rels ?? []
        // A caller may supply a Head or Receipt as a Route. Use the owner's
        // projected head so only route fields enter the next journal payload.
        const { seq: priorSeq, digest: previousDigest, ...versionRoute } = head
        const seq = (BigInt(priorSeq) + 1n).toString()
        const row = sealVersion({
          ...versionRoute, seq, prev: previousDigest, ts: Date.now(), actor, session, act, step,
          source: 'digital-objects', type, id, event, deleted, rels,
          data: deleted ? '' : sale?.data ?? cmd.data ?? live?.data ?? '',
          content: deleted ? '' : cmd.content ?? live?.content ?? '',
        })
        head = headAt(route, seq, row.digest)
        const receipt: OwnerReceipt = {
          ...head, act, step, key, inputHash, result: sale?.result ?? { type, id },
        }
        const versionText = JSON.stringify(row)
        const receiptText = JSON.stringify(receipt)
        versionBytes += Buffer.byteLength(versionText)
        receiptBytes += Buffer.byteLength(receiptText)
        // A small patch can inherit a large value or tombstone many links.
        if (bounded && versionBytes + receiptBytes > 1 << 20) throw Error('batch_too_large')
        if (!state && !changes.length) this.#init(versionRoute)
        try {
          this.#sql.exec(
            'INSERT INTO owner_versions(pos,digest,version,act,step,idem,receipt) VALUES(?,?,?,?,?,?,?)',
            position(seq), row.digest, versionText, act, step, key, receiptText
          )
        } catch (error) {
          throw isTooLarge(error) ? Error('version_too_large') : error
        }
        let claims = sale ? 1 : 0
        for (const link of rels) {
          // Imported reserved orders retain their claims after unlinking.
          if (!sale && !link.deleted && link.verb === 'reservedBy') {
            claims += this.#claimOrder(type, id, link.ref)
          }
          this.#sql.exec(link.deleted
            ? 'DELETE FROM owner_links WHERE type=? AND id=? AND verb=? AND ref=?'
            : 'INSERT OR IGNORE INTO owner_links(type,id,verb,ref) VALUES(?,?,?,?)',
            type, id, link.verb, link.ref)
        }
        // An unlink, tombstone or recreate must never release an issued print.
        // Replaying a known receipt already returned above without a new claim.
        if (claims || (prev && !deleted && cmd.data !== undefined)) {
          const floor = this.#floor(type, id)
          if (floor !== undefined || claims) {
            const next = sale ? sale.result.print + 1 : this.#counters(row.data).next
            const updated = printFloor(floor, next, claims)
            if (updated !== floor) this.#setFloor(type, id, updated)
          }
        }
        changes.push(row)
        links += rels.length
        pending++
        latest.set(record, row)
        return receipt
      })
      // Every journal position and receipt is durable. Only the final pointer
      // per document is visible at commit, so coalesce that secondary index.
      const docs = [...latest.values()]
      for (let i = 0; i < docs.length; i += 24) {
        const group = docs.slice(i, i + 24)
        this.#sql.exec(
          'INSERT INTO owner_docs(type,id,pos) VALUES ' + group.map(() => '(?,?,?)').join(',') +
            ' ON CONFLICT(type,id) DO UPDATE SET pos=excluded.pos',
          ...group.flatMap(doc => [doc.type, doc.id, position(doc.seq)])
        )
      }
      for (const row of changes) this.beforeCommit(row)
      return receipts
    })
    this.#usage.commits += changes.length
    this.#usage.replays += commands.length - changes.length
    this.#usage.versionBytes += versionBytes
    this.#usage.receiptBytes += receiptBytes
    this.#usage.linkChanges += links
    this.#usage.peakPending = Math.max(this.#usage.peakPending, pending)
    return result
  }

  async #advance(route: Route, head: Head, columns: Progress[]): Promise<void> {
    await this.#grant(route, 'ack')
    this.ctx.storage.transactionSync(() => {
      const state = this.#check(route)
      const pos = position(head.seq)
      if (routeKey(route) !== routeKey(head) || this.#position(route, pos).digest !== head.digest) {
        throw Error('invalid_head')
      }
      if (!state) return
      for (const column of columns) {
        if (pos <= state[column]) continue
        // Retry budgets apply to the undelivered suffix. Any proof of new
        // delivery progress starts the next suffix with a fresh budget.
        const reset = column === 'delivered' ? ',failures=0' : ''
        // Internal enum only. Never accept a column name from the wire.
        this.#sql.exec('UPDATE owner_state SET ' + column + '=?' + reset + ' WHERE singleton=1', pos)
      }
    })
  }

  /** Trusted contiguous proofs only. Ack means both sink audit AND required publication succeeded. */
  async ack(route: Route, head: Head) { await this.#advance(route, head, ['delivered', 'audited', 'published']) }
  async delivered(route: Route, head: Head) { await this.#advance(route, head, ['delivered']) }
  async audit(route: Route, head: Head) { await this.#advance(route, head, ['delivered', 'audited']) }
  async publish(route: Route, head: Head) { await this.#advance(route, head, ['published']) }

  /** Permanently quiesce the physical writer before changing external authority. */
  async fence(route: Route, expected: Head): Promise<Head> {
    // A lost reply can leave the external registry waiting on a frozen
    // writer. Only the still-authorized route can recover its exact fence.
    validateRoute(route)
    this.#check(route, true)
    this.#usage.grants++
    await this.authorize(route, 'write')
    return this.ctx.storage.transactionSync(() => {
      const state = this.#check(route, true)
      const head = this.#head(route)
      if (routeKey(expected) !== routeKey(route) || expected.digest !== head.digest ||
          expected.seq !== head.seq || this.#pending(head, state)) throw Error('invalid_head')
      if (!state) this.#init(route)
      if (!state?.fenced) this.#sql.exec('UPDATE owner_state SET fenced=1 WHERE singleton=1')
      return head
    })
  }

  /** The external source inventory can wake an owner after a retry budget is exhausted. */
  async sweep(route: Route): Promise<void> {
    await this.#grant(route, 'deliver')
    await this.#sendBatch(route, this.#check(route)?.delivered)
  }

  async #sendBatch(route: Route, cursor?: string): Promise<void> {
    if (!this.deliver || !cursor) return
    const batch = this.#history(route, seqOf(cursor), this.deliveryBatchSize)
    const last = batch.at(-1)
    if (!last) return
    this.#usage.sends++
    this.#usage.sendRows += batch.length
    try {
      await this.deliver(route, batch)
    } catch (error) {
      this.#usage.sendErrors++
      throw error
    }
    await this.delivered(route, last)
    await this.#wakePending(route)
  }

  async #wakePending(route: Route): Promise<void> {
    const state = this.#state()
    if (state && !state.fenced && state.delivered < position(this.#head(route).seq)) {
      await this.ctx.storage.setAlarm(Date.now() + this.alarmDelayMs)
    }
  }

  override async alarm(): Promise<void> {
    this.#usage.alarms++
    const state = this.#state()
    if (!state || state.fenced || !this.deliver) return
    const route: Route = JSON.parse(state.route)
    let cursor = state.delivered
    try {
      await this.#grant(route, 'deliver')
      cursor = this.#check(route)!.delivered
      await this.#sendBatch(route, cursor)
    } catch {
      // A proof can arrive while the sender is pending. Only the failed
      // batch may consume a retry, even when a new suffix is already waiting.
      const failed = this.#sql.exec<{ failures: number }>(
        'UPDATE owner_state SET failures=failures+1 WHERE singleton=1 AND delivered=? AND fenced=0 RETURNING failures',
        cursor
      ).toArray()[0]
      if (!failed) return this.#wakePending(route)
      const { failures } = failed
      if (failures <= 6) {
        await this.ctx.storage.setAlarm(Date.now() + Math.min(60_000, this.alarmDelayMs * 2 ** failures))
      }
    }
  }
}
