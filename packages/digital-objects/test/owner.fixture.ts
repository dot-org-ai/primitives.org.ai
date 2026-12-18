import { DurableObject } from 'cloudflare:workers'
import { DurableOwner } from '../src/durable-worker.js'
import { routeKey, type Head, type Route, type Version } from '../src/durable-contract.js'

export class Directory extends DurableObject {
  async grant(route: Route, floor?: Head | null) {
    await this.ctx.storage.put('grant', { key: routeKey(route), floor })
  }
  async authorize(route: Route) {
    const entry = await this.ctx.storage.get<{ key: string, floor?: Head | null }>('grant')
    if (entry?.key !== routeKey(route)) throw Error('forbidden')
    return entry.floor
  }
  async sends() { return await this.ctx.storage.get<string[]>('sent') ?? [] }
  async failThrough(limit: number) { await this.ctx.storage.put('fail', limit) }
  async send(seq: string) {
    const sent = [...await this.sends(), seq]
    await this.ctx.storage.put('sent', sent)
    if (sent.length <= (await this.ctx.storage.get<number>('fail') ?? 1)) throw Error('lost_response')
  }
}

export class TestOwner extends DurableOwner<{ DIRECTORY: DurableObjectNamespace<Directory> }> {
  #cap = 2
  #batch = 0
  enableBatch(trial: boolean) {
    this.#cap = trial ? 128 : 2
    this.#batch = 64
  }
  protected override get maxBatchSize() { return this.#batch }
  protected override get backlogCap() { return this.#cap }
  protected override get alarmDelayMs() { return 60_000 }
  #deliveryRows = 1
  enableWideDelivery() { this.#deliveryRows = 100 }
  protected override get deliveryBatchSize() { return this.#deliveryRows }
  protected override async authorize(route: Route) {
    const floor = await this.env.DIRECTORY.getByName(route.obj).authorize(route)
    if (floor !== undefined) this.checkCommittedFloor(route, floor)
  }
  #ackBeforeReply = false
  ackBeforeReply() { this.#ackBeforeReply = true }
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

export default { fetch() { return new Response('no public access', { status: 403 }) } }
