// Host fixtures connect the production primitives. Only storage, workflow
// persistence and the outside publisher are local substitutes.
import { createHash } from 'node:crypto'
import { assemble } from './src/assembly.ts'
import { createDurableProvider } from '../ai-database/src/durable.ts'
import { sanitizeProps } from '../ai-props/src/validate.ts'
import { createCloudflareWorkflowsDurableExecution } from '../ai-workflows/src/durable-execution.ts'
import { canApproveRequest } from '../business-as-code/src/roles.ts'
import { scopeKey } from '../digital-objects/src/durable-contract.ts'
import { createTaskQueue } from '../digital-tasks/src/queue.ts'
import { createRegistry, listMCPTools } from '../digital-tools/src/registry.ts'
import { wrapTool } from '../digital-tools/src/wrap.ts'
import { canonicalize } from '../graphdl/src/ids/index.ts'
import { LifecycleStoreMemory } from '../human-in-the-loop/src/lifecycle-store-memory.ts'
import { claim } from '../human-in-the-loop/src/request-lifecycle.ts'
import { AuthBrokerImpl } from '../org.ai/src/identity.ts'

const approved = { steps: ['verify', 'publish'], offer: { amount: 100, currency: 'USD' } }
const release = (definition) => createHash('sha256').update(canonicalize(definition)).digest('hex')

export const resume = {
  id: 'resume-approved-release',
  given: 'a paused build with an approved definition and a versioned publication operation',
  when: 'a fresh worker resumes after the provider, its terms or the approver grant may have changed',
  then: 'only the approved version with current authority can publish and a replay reuses the completed step',
  domains: {
    provider: ['original', 'reordered-keys', 'new-price', 'new-steps', 'missing'],
    seat: ['approver', 'operator', 'revoked'],
    frozen: [true, false],
  },
  model({ provider, seat, frozen }) {
    const available = provider === 'original' || provider === 'reordered-keys'
    const allowed = seat === 'approver' && !frozen
    const outcome = !available
      ? 'unresolved_operation'
      : allowed
      ? 'published'
      : 'operation_unavailable'
    return { outcomes: [outcome, outcome], prices: available && allowed ? [100] : [] }
  },
  async observe({ provider, seat, frozen }) {
    let saved
    const binding = {
      async create({ params }) {
        saved = JSON.stringify(params)
        return { id: 'run' }
      },
    }
    const start = createCloudflareWorkflowsDurableExecution({ binding, waitForCompletion: false })
    const id = 'Startup.publish'
    await start.run('build', async () => {}, { id, version: release(approved) })
    const prices = []
    const current = globalThis.structuredClone(approved)
    if (provider === 'reordered-keys') current.offer = { currency: 'USD', amount: 100 }
    if (provider === 'new-price') current.offer.amount += 1
    if (provider === 'new-steps') current.steps.reverse()
    const role = seat === 'operator' ? { canHandle: ['publish'] } : { canApprove: ['publish'] }
    const identity = { level: 2, frozen, scopes: seat === 'revoked' ? [] : [id] }
    const broker = new AuthBrokerImpl()
    const publish = {
      id,
      version: release(current),
      async execute() {
        prices.push(current.offer.amount)
        return 'published'
      },
    }
    const completed = new Map()
    const steps = {
      async do(name, run) {
        if (!completed.has(name)) completed.set(name, await run())
        return completed.get(name)
      },
    }
    async function replay() {
      const worker = createCloudflareWorkflowsDurableExecution({ binding })
      worker.register('build', async (ctx) => {
        const api = assemble(
          [ctx.input],
          provider === 'missing' ? [] : [publish],
          (op) =>
            canApproveRequest(role, 'publish') && broker.check(identity, { scopes: [op.id] }).ok
        )
        return ctx.step('publish', () => api.invoke(ctx.input.id, {}))
      })
      try {
        return await worker.entrypointHandler(
          { payload: JSON.parse(saved), instanceId: 'run' },
          steps
        )
      } catch (error) {
        if (!['unresolved_operation', 'operation_unavailable'].includes(error.message)) throw error
        return error.message
      }
    }
    return { outcomes: [await replay(), await replay()], prices }
  },
}

const operation = { id: 'Offer.read', version: '1' }
export const scopedRead = {
  id: 'scoped-offer-read',
  given: 'a versioned offer visible through a direct call, an HTTP tool or an MCP tool catalog',
  when: 'an agent tries to read it after discovery with private scope overrides in its input',
  then: 'all paths enforce current access, query only the bound scope and expose only approved fields from the pinned release',
  domains: {
    env: ['test', 'live'],
    actor: ['member', 'revoked', 'other-business', 'other-environment', 'split-grants'],
    result: ['current', 'cross-tenant', 'cross-environment', 'newer-release', 'stale'],
    transport: ['direct', 'http', 'catalog'],
  },
  model({ actor, env, result }) {
    const visible = actor === 'member' || actor === 'revoked'
    const allowed = actor === 'member'
    return {
      catalog: visible ? ['Offer.read'] : [],
      queries: allowed ? [['one', env, 'approved', 'offer']] : [],
      outcome: !allowed
        ? 'denied'
        : result === 'current'
        ? { name: 'Review', price: 0 }
        : 'unavailable',
    }
  },
  async observe({ actor, env, result, transport }) {
    const other = env === 'live' ? 'test' : 'live'
    const scope = { tenant: 'one', env, ns: 'shop', branch: 'main', variant: 'control' }
    const receipt = {
      ...scope,
      owner: 'catalog',
      obj: 'primary',
      gen: 1,
      epoch: 1,
      seq: '2',
      digest: 'a'.repeat(64),
    }
    const queries = []
    const client = {
      async query([requested], query, options) {
        queries.push([requested.tenant, requested.env, options.asOf[0], query.id])
        const head = { ...receipt }
        if (result === 'stale') head.seq = '1'
        if (result === 'cross-tenant') head.tenant = 'two'
        if (result === 'cross-environment') head.env = other
        const commit = result === 'newer-release' ? 'next' : 'approved'
        return {
          pins: [{ scope, heads: [head], commit }],
          rows: [
            {
              ...head,
              id: 'offer',
              type: 'Offer',
              deleted: 0,
              data: '{"name":"Review","price":0,"internal":"margin"}',
            },
          ],
        }
      },
    }
    const snapshot = createDurableProvider({ scope, client, route: () => 'catalog' }).snapshot({
      asOf: ['approved'],
      atLeast: [receipt],
    })
    // The grant is indivisible. An agent managing A/test and B/live
    // must not gain A/live by combining pieces of its two grants.
    const permission = (tenant, stage) => JSON.stringify([tenant, stage, operation.id])
    const grants = [permission('one', env)]
    const identity = { level: 2, scopes: [...grants] }
    if (actor === 'other-business') identity.scopes = [permission('two', env)]
    if (actor === 'other-environment') identity.scopes = [permission('one', other)]
    if (actor === 'split-grants')
      identity.scopes = [permission('two', env), permission('one', other)]
    const broker = new AuthBrokerImpl()
    const api = assemble(
      [operation],
      [
        {
          ...operation,
          async execute(input) {
            const offer = await snapshot.get('Offer', input.id)
            return sanitizeProps(offer, { name: 'Name', price: 'Price (number)' })
          },
        },
      ],
      () => broker.check(identity, { minLevel: 1, scopes: grants }).ok
    )
    const registry = createRegistry()
    const invoke = (input) =>
      api.invoke(operation.id, input).catch((error) => {
        if (error.message === 'operation_unavailable') return 'denied'
        if (['scope_mismatch', 'incomplete_snapshot'].includes(error.message)) return 'unavailable'
        throw error
      })
    const tool = {
      id: operation.id,
      name: 'Read offer',
      description: 'Public offer',
      parameters: [{ name: 'id', required: true, schema: { type: 'string' } }],
      auth: { required: 'apiKey', scopes: grants },
      handler: invoke,
    }
    for (const op of await api.list()) registry.register({ ...tool, id: op.id })
    const catalog = listMCPTools(registry).map((entry) => entry.name)
    if (actor === 'revoked') identity.scopes = []
    const input = { id: 'offer', tenant: 'two', env: other, asOf: ['next'], scopes: grants }
    let outcome
    if (transport === 'http') {
      const http = wrapTool(
        {
          async gate(_request, need) {
            return broker.check(identity, need)
          },
        },
        undefined,
        tool
      )
      const response = await http(
        new globalThis.Request('https://example.test/offer', {
          method: 'POST',
          body: JSON.stringify(input),
          headers: { 'content-type': 'application/json' },
        })
      )
      outcome = response.status === 403 ? 'denied' : await response.json()
    } else if (transport === 'catalog') {
      const selected = registry.get(operation.id)
      outcome = selected ? await selected.handler(input) : 'denied'
    } else outcome = await invoke(input)
    return { catalog, queries, outcome }
  },
}

// Both stores use local IDs. The host selects a partition from the authenticated
// scope before either store sees a task ID. A project filter alone cannot do this.
async function openWork(scope) {
  const queue = createTaskQueue()
  const reviews = new LifecycleStoreMemory()
  const createdAt = new Date(0)
  const task = { createdAt, priority: 'normal', status: 'queued', verb: 'review', id: 'review' }
  await queue.add({ ...task, allowedWorkers: ['human'] })
  await queue.add({
    ...task,
    id: 'publish',
    verb: 'publish',
    status: 'blocked',
    allowedWorkers: ['agent'],
    dependencies: [{ taskId: 'review', type: 'blocked_by' }],
  })
  const item = claim(
    {
      id: 'review',
      status: 'pending',
      kind: 'approve',
      title: 'Publish release',
      artifact: { kind: 'Release', id: 'current' },
      studioId: scope.tenant,
      businessId: scope.ns,
      priority: 'normal',
      assignee: 'reviewer',
      createdAt,
      updatedAt: createdAt,
      slaDeadline: new Date('2100-01-01'),
    },
    { claimedBy: 'reviewer', claimedAt: new Date(100) }
  )
  if (item instanceof Error) throw item
  await reviews.create(item)
  return { queue, reviews }
}

export const isolatedApproval = {
  id: 'isolated-approval',
  given: 'two independently scoped businesses or previews use identical review and publication IDs',
  when: 'a reviewer or an operator submits a decision and each automation tries to continue',
  then: 'only the approved scope may proceed and a rejected or unauthorized decision cannot release work',
  domains: {
    difference: ['tenant', 'env', 'ns', 'branch', 'variant', 'separator'],
    target: [0, 1],
    actor: ['reviewer', 'other-reviewer', 'operator', 'agent'],
    decision: ['approve', 'reject'],
  },
  model({ target, actor, decision }) {
    const states = [0, 1].map((index) => {
      if (actor !== 'reviewer' || index !== target) return ['claimed', null, 'queued', false]
      return decision === 'approve'
        ? ['completed', 'approve', 'completed', true]
        : ['completed', 'reject', 'failed', false]
    })
    return { result: actor === 'reviewer' ? 'recorded' : 'denied', states }
  },
  async observe({ difference, target, actor, decision }) {
    const base = { tenant: 'one', env: 'test', ns: 'shop', branch: 'main', variant: 'one/two' }
    const second =
      difference === 'separator'
        ? { ...base, branch: 'main/one', variant: 'two' }
        : { ...base, [difference]: difference === 'env' ? 'live' : 'other' }
    const scopes = [base, second]
    const stores = new Map()
    for (const scope of scopes) stores.set(scopeKey(scope), await openWork(scope))
    const select = (scope) => stores.get(scopeKey(scope))
    // Vary one factor at a time. One caller lacks the role, one lacks the
    // assignment and a non-human worker shares the reviewer's local ID.
    const worker = {
      id: actor === 'other-reviewer' ? 'alternate' : 'reviewer',
      type: actor === 'agent' ? 'agent' : 'human',
    }
    const role = actor === 'operator' ? { canHandle: ['publish'] } : { canApprove: ['publish'] }
    const op = { id: 'Release.review', version: '1' }
    const api = assemble(
      [op],
      [
        {
          ...op,
          async execute(input) {
            const { queue, reviews } = select(scopes[target])
            if (!(await queue.claim('review', worker))) return 'denied'
            const review = await reviews.complete('review', {
              resolvedBy: worker.id,
              verb: input.verb,
            })
            if (review.resolution.verb === 'approve') await queue.complete('review', review.id)
            else await queue.fail('review', 'rejected')
            return 'recorded'
          },
        },
      ],
      async () => {
        const request = await select(scopes[target]).reviews.get('review')
        return request.claimedBy === worker.id && canApproveRequest(role, 'publish')
      }
    )
    const result = await api
      .invoke(op.id, { verb: decision, scope: scopes[1 - target] })
      .catch((error) => {
        if (error.message !== 'operation_unavailable') throw error
        return 'denied'
      })
    const states = await Promise.all(
      scopes.map(async (scope) => {
        const { queue, reviews } = select(scope)
        const request = await reviews.get('review')
        return [
          request.status,
          request.resolution?.verb ?? null,
          (await queue.get('review')).status,
          await queue.claim('publish', { type: 'agent', id: 'publisher' }),
        ]
      })
    )
    return { result, states }
  },
}
