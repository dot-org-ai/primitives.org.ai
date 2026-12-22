// Loopback fixture only. Synthetic actor, grant and object. Never deploy.
import { assemble } from '../../packages/ai-primitives/src/assembly.ts'
import { DurableOwner } from '../../packages/digital-objects/src/durable-worker.ts'
import { canonical, routeKey } from '../../packages/digital-objects/src/durable-contract.ts'
import { sendJournal } from '../../packages/digital-objects/src/durable-pipeline.ts'
import { TaskServiceCore, TaskStateDO } from '../../packages/digital-tasks/src/worker.ts'

export { TaskStateDO }
export { PurchaseOwner } from './purchase.mjs'
export { CardProvider, EffectOwner } from './effects.mjs'

const scope = {
  tenant: 'one',
  env: 'test',
  ns: 'bookmarks',
  branch: 'main',
  variant: 'control',
  owner: 'buyer',
  gen: 1,
  epoch: 1,
}
const operation = { id: 'Bookmark.save', version: '1' }
const routeFor = (obj) => ({ ...scope, obj: obj.toString() })

const command = {
  actor: 'buyer',
  session: 'local',
  act: 'save-A',
  key: 'save-A',
  step: 1,
  type: 'Bookmark',
  id: 'A',
  event: 'saved',
  expected: '0',
  data: JSON.stringify({ listing: 'A', release: 'R1' }),
}

const link = {
  ...command,
  key: 'edit-A',
  act: 'edit',
  expected: '1',
  event: 'link',
  rels: [{ verb: 'in', ref: 'project:1', deleted: 0 }],
}
const update = {
  ...command,
  key: 'edit-A',
  act: 'edit',
  step: 2,
  expected: '2',
  event: 'update',
  data: JSON.stringify({ listing: 'A', release: 'R2' }),
}

export class TestOwner extends DurableOwner {
  get maxBatchSize() {
    return 2
  }
  get alarmDelayMs() {
    return 600000
  } // The driver triggers each sweep explicitly.
  async authorize(route) {
    if (routeKey(route) !== routeKey(routeFor(this.ctx.id))) throw Error('forbidden')
    if (this.floor) this.checkCommittedFloor(route, this.floor)
  }
  beforeCommit(row) {
    if (this.abort && row.seq === '3') throw Error('aborted')
  }
  async probeBatch({ failure, retry }) {
    const route = routeFor(this.ctx.id)
    const seed = await this.mutate(route, command)
    const read = async () => {
      const { committed, receipts } = await this.inspect(route)
      const saved = await this.get(route, command.type, command.id)
      const links = await this.links(route, command.type, command.id)
      return {
        committed: committed.seq,
        receipts,
        release: JSON.parse(saved.data).release,
        links: links.map((edge) => edge.ref),
      }
    }
    // The second step sees the first step's uncommitted version and link.
    const faults = {
      stale: { expected: '1' },
      head: { expectedHead: seed },
      collision: { step: 1 },
      identity: { actor: 'other' },
    }
    const write = (steps) => this.mutateBatch(route, steps, route.gen)
    this.abort = failure === 'abort'
    let outcome = 'committed'
    let original
    try {
      original = await write([link, { ...update, ...faults[failure] }])
    } catch (error) {
      if (
        ![
          'version_conflict',
          'head_conflict',
          'idempotency_conflict',
          'mixed_batch_identity',
          'aborted',
        ].includes(error.message)
      )
        throw error
      outcome = error.message
    }
    this.abort = false
    const first = await read()
    original ??= await write([link, update])
    const changes = {
      rotated: { session: 'next' },
      actor: { actor: 'other' },
      key: { key: 'other' },
      action: { act: 'other' },
    }
    const steps = [link, update].map((item) => ({ ...item, ...changes[retry] }))
    if (retry === 'payload') steps[1].data = '{}'
    let replay
    try {
      replay = canonical(await write(steps)) === canonical(original) ? 'same' : 'changed'
    } catch (error) {
      if (error.message !== 'idempotency_conflict') throw error
      replay = error.message
    }
    const history = (await this.history(route)).map((row) => [row.seq, row.session])
    return {
      outcome,
      first,
      receipts: original.map((item) => item.seq),
      replay,
      history,
      final: await read(),
    }
  }
  async probeGrant({ operation, fault }) {
    const route = routeFor(this.ctx.id)
    const first = await this.mutate(route, command)
    const last = await this.mutate(route, link)
    const changes = {
      environment: { env: 'live' },
      tenant: { tenant: 'two' },
      namespace: { ns: 'other' },
      branch: { branch: 'preview' },
      variant: { variant: 'B' },
      owner: { owner: 'other' },
      object: { obj: 'different' },
      generation: { gen: 2 },
      epoch: { epoch: 2 },
    }
    const requested = { ...route, ...changes[fault] }
    this.floor = fault === 'prefix' ? first : last
    if (fault === 'missing') this.floor = { ...last, seq: '3', digest: 'c'.repeat(64) }
    if (fault === 'fork') this.floor = { ...first, digest: 'c'.repeat(64) }
    let result
    try {
      if (operation === 'get') result = (await this.get(requested, command.type, command.id)).seq
      else if (operation === 'retry') result = (await this.mutate(requested, command)).seq
      else if (operation === 'update') result = (await this.mutate(requested, update)).seq
      else if (operation === 'ack') {
        await this.ack(requested, { ...last, ...requested })
        result = 'ack'
      } else throw Error('bad_operation')
    } catch (error) {
      if (!['fenced', 'owner_rollback'].includes(error.message)) throw error
      result = error.message
    }
    this.floor = null
    const { committed, audited, published } = await this.inspect(route)
    return {
      result,
      committed: committed.seq,
      released: audited.seq === published.seq ? audited.seq : 'split',
    }
  }
  async probeBacklog({ audited, published, publicationFirst }) {
    const route = routeFor(this.ctx.id)
    const heads = [await this.head(route)]
    for (const item of [command, link, update]) heads.push(await this.mutate(route, item))
    await this.delivered(route, heads[3])
    if (publicationFirst) await this.publish(route, heads[published])
    await this.audit(route, heads[audited])
    if (!publicationFirst) await this.publish(route, heads[published])
    await this.ack(route, heads[0])
    const state = await this.inspect(route)
    let retired = true
    try {
      await this.fence(route, heads[3])
    } catch (error) {
      if (error.message !== 'invalid_head') throw error
      retired = false
    }
    return {
      delivered: Number(state.delivered.seq),
      audited: Number(state.audited.seq),
      published: Number(state.published.seq),
      pending: state.pending,
      retired,
    }
  }
  // Each edge gets fresh SQLite state. Replay its shortest prefix and
  // observe both endpoints through the same public owner operations.
  async probe(events) {
    const route = routeFor(this.ctx.id)
    let pin = await this.head(route)
    const read = async () => {
      try {
        const { committed, delivered, audited, published, pending } = await this.inspect(route)
        return {
          committed: Number(committed.seq),
          delivered: Number(delivered.seq),
          audited: Number(audited.seq),
          published: Number(published.seq),
          pending,
          fenced: false,
        }
      } catch (error) {
        if (error.message !== 'fenced') throw error
        return { fenced: true, committed: Number(pin.seq) }
      }
    }
    for (const [i, event] of events.entries()) {
      const last = i === events.length - 1
      const before = last ? await read() : null
      let allowed = true
      try {
        if (event === 'save') pin = await this.mutate(route, command)
        else if (['delivered', 'audit', 'publish', 'ack', 'fence'].includes(event))
          await this[event](route, pin)
        else throw Error('bad_event')
      } catch (error) {
        if (!last || !['fenced', 'invalid_head'].includes(error.message)) throw error
        allowed = false
      }
      if (last) return { before, state: await read(), allowed }
    }
    throw Error('empty_trace')
  }
  async deliver(route, batch) {
    // Standalone workerd has no Pipelines binding. Simulate two stream rolls
    // with its local R2 service and lose the first response after the write.
    const bucket = this.env.FILES
    await sendJournal(
      {
        async send(records) {
          const first = !(await bucket.head('first.ndjson'))
          await bucket.put(
            first ? 'first.ndjson' : 'retry.ndjson',
            records.map((record) => JSON.stringify(record)).join('\n') + '\n'
          )
          if (first) throw Error('lost_reply')
        },
      },
      route,
      batch
    )
  }
}

async function raceTaskAttempts(callers, attempt, allowedRefusals) {
  const results = await Promise.allSettled(Array.from({ length: callers }, () => attempt()))
  let refused = 0
  for (const result of results) {
    if (result.status === 'fulfilled') continue
    const error = result.reason
    if (error?.constructor !== Error || !allowedRefusals.includes(error.message)) throw error
    refused++
  }
  return { accepted: callers - refused, refused }
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname
    const id = env.OWNERS.idFromName('test-buyer')
    const route = routeFor(id)
    const owner = env.OWNERS.get(id)
    if (request.method === 'GET' && path === '/inspect')
      return Response.json(await owner.inspect(route))
    if (request.method === 'GET' && path === '/evidence') {
      const pin = await owner.head(route)
      return Response.json({
        page: await owner.receiptPage(route, pin),
        history: await owner.history(route),
        saved: await owner.get(route, 'Bookmark', 'A'),
        files: await Promise.all(
          ['first.ndjson', 'retry.ndjson'].map(async (key) => (await env.FILES.get(key)).text())
        ),
      })
    }
    if (request.method !== 'POST') return new Response(null, { status: 405 })
    if (path === '/purchase') {
      const { input, payload } = await request.json()
      const key = env.PURCHASES.idFromName(JSON.stringify(input))
      return Response.json(await env.PURCHASES.get(key).probe(input, payload))
    }
    if (path === '/effect') {
      const { input, first } = await request.json()
      return Response.json(await env.EFFECTS.getByName(JSON.stringify(input)).probe(input, first))
    }
    if (path === '/task-result') {
      const { provider, callers, ready } = await request.json()
      if (![1, 2].includes(callers)) return new Response(null, { status: 400 })
      let calls = 0
      const AI = {
        async run() {
          calls++
          if (provider === 'offline') throw Error('offline')
          return { response: provider === 'result' ? 'reviewed' : '' }
        },
      }
      const bindings = {
        TASK_STATE: env.TASK_STATE,
        ...(provider !== 'missing' && { AI }),
      }
      const service = new TaskServiceCore(bindings, { scope })
      const { id } = await service.create({
        name: 'review',
        description: 'Review proposal',
        dependencies: ready ? [] : ['waiting'],
      })
      const child = await service.create({
        name: 'send',
        description: 'Send result',
        dependencies: [id],
      })
      const { refused } = await raceTaskAttempts(
        callers,
        () => new TaskServiceCore(bindings, { scope }).executeWithAI(id),
        ready
          ? [
              `Task ${id} is already in progress`,
              'Cannot execute completed task',
              'Cannot execute failed task',
            ]
          : [`Task ${id} is blocked by dependencies`]
      )
      const task = await service.getStatus(id)
      return Response.json({
        calls,
        refused,
        status: task.status,
        error: Boolean(task.error),
        output: task.output ?? null,
        dependent: (await service.getStatus(child.id)).status,
      })
    }
    if (path === '/retry-task') {
      const { limit, prior, callers } = await request.json()
      if (![1, 2].includes(callers)) return new Response(null, { status: 400 })
      const service = new TaskServiceCore(env, { scope })
      const { id } = await service.create({
        name: 'review',
        description: 'Review proposal',
        input: 'proposal',
        metadata: { retryCount: prior, ...(limit !== null && { maxRetries: limit }) },
      })
      await service.execute(id)
      await service.updateProgress(id, 50)
      await service.fail(id, 'supplier unavailable')
      const result = await raceTaskAttempts(
        callers,
        () => new TaskServiceCore(env, { scope }).retry(id),
        ['Cannot retry task that is not failed', `Task ${id} has exceeded max retries (${limit})`]
      )
      return Response.json({ id, ...result })
    }
    if (path === '/retry-state') {
      const id = await request.text()
      const task = await new TaskServiceCore(env, { scope }).getStatus(id)
      const other = new TaskServiceCore(env, { scope: { ...scope, tenant: 'two' } })
      if (await other.getStatus(id)) throw Error('task crossed its tenant boundary')
      return Response.json({
        status: task.status,
        count: task.metadata.retryCount,
        input: task.input,
        error: task.error ?? null,
        progress: task.progress?.percent ?? null,
        started: task.startedAt !== undefined,
        finished: task.completedAt !== undefined,
      })
    }
    if (['/batch', '/grant', '/backlog'].includes(path)) {
      const input = await request.json()
      const fresh = env.OWNERS.get(env.OWNERS.newUniqueId())
      if (path === '/batch') return Response.json(await fresh.probeBatch(input))
      if (path === '/grant') return Response.json(await fresh.probeGrant(input))
      return Response.json(await fresh.probeBacklog(input))
    }
    if (path === '/progress') {
      const events = await request.json()
      if (!Array.isArray(events) || events.length > 8) return new Response(null, { status: 400 })
      const fresh = env.OWNERS.get(env.OWNERS.newUniqueId())
      return Response.json(await fresh.probe(events))
    }
    if (path === '/sweep') {
      try {
        await owner.sweep(route)
        return new Response(null, { status: 204 })
      } catch (error) {
        if (!error.message.includes('lost_reply')) throw error
        return new Response(null, { status: 503 })
      }
    }
    const api = assemble(
      [operation],
      [
        {
          ...operation,
          execute: () => owner.mutate(route, command),
        },
      ],
      () => path === '/save'
    )
    if (path === '/denied' || path === '/save') {
      try {
        return Response.json(await api.invoke(operation.id, null))
      } catch (error) {
        if (error.message !== 'operation_unavailable') throw error
        return new Response(null, { status: 403 })
      }
    }
    return new Response(null, { status: 404 })
  },
}
