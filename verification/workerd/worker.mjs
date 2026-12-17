// Loopback fixture only. Synthetic actor, grant and object. Never deploy.
import { assemble } from '../../packages/ai-primitives/src/assembly.ts'
import { DurableOwner } from '../../packages/digital-objects/src/durable-worker.ts'
import { routeKey } from '../../packages/digital-objects/src/durable-contract.ts'
import { sendJournal } from '../../packages/digital-objects/src/durable-pipeline.ts'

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

export class TestOwner extends DurableOwner {
  get alarmDelayMs() {
    return 600000
  } // The driver triggers each sweep explicitly.
  async authorize(route) {
    if (routeKey(route) !== routeKey(routeFor(this.ctx.id))) throw Error('forbidden')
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
