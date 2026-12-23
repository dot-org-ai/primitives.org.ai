import { DurableObject } from 'cloudflare:workers'
import { DO } from '../src/do.js'
import { DurableOwner } from '../src/durable-worker.js'
import { routeKey, type Head, type Route, type Version } from '../src/durable-contract.js'
import { fetchNamespace, type Env } from '../src/ns-exports.js'

export { NS } from '../src/ns-exports.js'

export class Directory extends DurableObject {
  async grant(route: Route, floor?: Head | null) {
    await this.ctx.storage.put('grant', { key: routeKey(route), floor })
  }
  async authorize(route: Route) {
    const entry = await this.ctx.storage.get<{ key: string; floor?: Head | null }>('grant')
    if (entry?.key !== routeKey(route)) throw Error('forbidden')
    return entry.floor
  }
  async sends() {
    return (await this.ctx.storage.get<string[]>('sent')) ?? []
  }
  async failThrough(limit: number) {
    await this.ctx.storage.put('fail', limit)
  }
  async send(seq: string) {
    const sent = [...(await this.sends()), seq]
    await this.ctx.storage.put('sent', sent)
    if (sent.length <= ((await this.ctx.storage.get<number>('fail')) ?? 1))
      throw Error('lost_response')
  }
}

export class TestOwner extends DurableOwner<{ DIRECTORY: DurableObjectNamespace<Directory> }> {
  #cap = 2
  #batch = 0
  enableBatch(trial: boolean) {
    this.#cap = trial ? 128 : 2
    this.#batch = 64
  }
  protected override get maxBatchSize() {
    return this.#batch
  }
  protected override get backlogCap() {
    return this.#cap
  }
  protected override get alarmDelayMs() {
    return 60_000
  }
  #deliveryRows = 1
  enableWideDelivery() {
    this.#deliveryRows = 100
  }
  protected override get deliveryBatchSize() {
    return this.#deliveryRows
  }
  protected override async authorize(route: Route) {
    const floor = await this.env.DIRECTORY.getByName(route.obj).authorize(route)
    if (floor !== undefined) this.checkCommittedFloor(route, floor)
  }
  #ackBeforeReply = false
  ackBeforeReply() {
    this.#ackBeforeReply = true
  }
  protected override async deliver(route: Route, rows: Version[]) {
    if (this.#ackBeforeReply) {
      this.#ackBeforeReply = false
      await this.ack(route, rows.at(-1)!)
    }
    for (const row of rows) await this.env.DIRECTORY.getByName(row.obj).send(row.seq)
  }
  protected override beforeCommit(row: Version) {
    if (row.event === 'abort') throw Error('injected_rollback')
  }
}

/** Has nowhere to deliver, so it leaves no alarms behind. */
export class EffectWriter extends DurableOwner {
  grant(route: Route) {
    this.ctx.storage.kv.put('grant', routeKey(route))
  }
  /** End this instance. The next request constructs a new one from its SQLite file. */
  restart() {
    this.ctx.abort('restarted')
  }
  erase() {
    const { sql } = this.ctx.storage
    for (const { name } of sql
      .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE name LIKE 'owner_%'")
      .toArray())
      sql.exec(`DELETE FROM ${name}`)
  }
  protected override get maxBatchSize() {
    return 2
  }
  protected override async authorize(route: Route) {
    if (this.ctx.storage.kv.get('grant') !== routeKey(route)) throw Error('forbidden')
  }
}

export interface Payment {
  id: string
  key: string
  amount: string
}

/** An outside service with its own storage. It knows nothing about our journal or processes. */
export class Provider extends DurableObject {
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never)
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS calls (account TEXT PRIMARY KEY, n INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS payments (
        account TEXT NOT NULL, n INTEGER NOT NULL, key TEXT NOT NULL, body TEXT NOT NULL,
        amount TEXT NOT NULL, PRIMARY KEY(account,n)
      );
    `)
  }
  async pay(
    account: string,
    key: string,
    body: string,
    amount: string,
    dedupes: boolean
  ): Promise<Payment> {
    const { sql } = this.ctx.storage
    sql.exec('INSERT INTO calls VALUES(?,1) ON CONFLICT(account) DO UPDATE SET n=n+1', account)
    const rows = sql
      .exec<{ n: number; key: string; body: string }>(
        'SELECT n,key,body FROM payments WHERE account=?',
        account
      )
      .toArray()
    const prior = dedupes ? rows.find((row) => row.key === key) : undefined
    if (prior && prior.body !== body) throw Error('key_reused')
    const n = prior?.n ?? rows.length + 1
    if (!prior) sql.exec('INSERT INTO payments VALUES(?,?,?,?,?)', account, n, key, body, amount)
    return { id: 'pay_' + n, key, amount }
  }
  async find(account: string, key: string): Promise<Payment | null> {
    return (await this.payments(account)).find((payment) => payment.key === key) ?? null
  }
  async payments(account: string): Promise<Payment[]> {
    return this.ctx.storage.sql
      .exec<{ n: number; key: string; amount: string }>(
        'SELECT n,key,amount FROM payments WHERE account=? ORDER BY n',
        account
      )
      .toArray()
      .map(({ n, key, amount }) => ({ id: 'pay_' + n, key, amount }))
  }
  async calls(account: string): Promise<number> {
    return (
      this.ctx.storage.sql
        .exec<{ n: number }>('SELECT n FROM calls WHERE account=?', account)
        .toArray()[0]?.n ?? 0
    )
  }
}

/** The sessions that the host below accepts, by bearer token. */
export const sessions = new Map<string, { namespace: string; active: boolean }>()

/** A host with several tenants. It authenticates the caller, then builds the grant. */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const token = request.headers.get('authorization')?.replace('Bearer ', '') ?? ''
    const session = sessions.get(token)
    if (!session) return new Response('no public access', { status: 403 })
    return fetchNamespace(request, env, {
      namespace: session.namespace,
      authorize: () => sessions.get(token)?.active === true,
    })
  },
}

const makeNote = () =>
  DO({
    $type: 'Note',
    $version: 2,
    'migrate.2': () => {
      if (failures-- > 0) throw new Error('disk full')
    },
  })
let failures = 0
let Note = makeNote()

/** Binds a definition of this module in its constructor, as an application does */
export class NoteObject extends DurableObject {
  private notes: typeof Note

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env)
    const { kv } = ctx.storage
    this.notes = Note.bind({
      get: <T>(key: string) => kv.get<T>(key) ?? null,
      put: (key, value) => kv.put(key, value),
      delete: (key) => kv.delete(key),
      list: (options) => new Map(kv.list(options)),
    })
  }

  /** The objects that start after this share a new definition */
  newDefinition(): void {
    Note = makeNote()
  }

  /** The migration of the object that starts next fails */
  failNext(): void {
    failures = 1
  }

  add(id: string): string[] {
    this.notes.create(id, {})
    return this.notes.instances().map(({ $id }) => $id)
  }

  /** With the definition itself, not with what bind() returned */
  addShared(id: string): string[] {
    Note.create(id, {})
    return Note.instances().map(({ $id }) => $id)
  }

  async wipe(): Promise<void> {
    await this.ctx.storage.deleteAll()
  }

  restart(): void {
    this.ctx.abort('restarted')
  }
}
