// One committed position with acknowledgements arriving independently.
// A source audit proves delivery. Publication can precede both.
import {
  transitions,
  prepareProperties,
  proposeFeature,
} from '../../packages/digital-specs/src/finite.mjs'

const empty = { committed: 0, delivered: 0, audited: 0, published: 0, pending: 0, fenced: false }
const events = ['save', 'delivered', 'audit', 'publish', 'ack', 'fence']
export const retries = { limit: [0, 1, 2, null], prior: [0, 1], callers: [1, 2] }
export const purchases = {
  env: ['test', 'live'],
  attempt: [
    { first: 'stale', retry: 'rotated' },
    { first: 'abort', retry: 'rotated' },
    ...['lost', 'advanced'].flatMap((first) =>
      ['rotated', 'actor', 'payload', 'revoked', 'tenant', 'environment', 'generation'].map(
        (retry) => ({ first, retry })
      )
    ),
  ],
}

// Where the first process stopped, relative to one outside call.
export const effects = {
  provider: ['dedupes', 'repeats'],
  stop: ['unsent', 'unrecorded', 'ambiguous'],
  retry: ['release', 'arguments', 'fresh', 'revoked'],
}

function effectModel({ provider, stop, retry }) {
  const dedupes = provider === 'dedupes'
  const made = stop === 'unsent' ? 0 : 1
  // Only a live process that saw the ambiguity can have recorded it.
  const held = 'A7 v1 active awaiting-evidence'
  const asked = !dedupes && stop === 'ambiguous'
  const resumed = retry === 'release' || retry === 'revoked'
  const repeated = dedupes && retry === 'release'
  const original = repeated ? 'A7 v1 completed' : asked || resumed ? held : 'A7 v1 active'
  const fresh = retry === 'fresh' ? 1 : 0
  const extra = fresh ? ['A8 v2 completed'] : []
  // A blocked repeat never reached the provider. Finishing it later may need outside evidence.
  const blocked = retry === 'revoked' || !dedupes
  const occurred = made || !blocked ? 1 : 0
  return {
    first: asked
      ? 'active awaiting-evidence'
      : stop === 'ambiguous'
      ? 'lost_reply'
      : 'process_gone',
    restored: true,
    retry: {
      release: dedupes ? 'completed' : 'active awaiting-evidence',
      arguments: 'idempotency_conflict',
      fresh: 'completed',
      revoked: 'active awaiting-evidence',
    }[retry],
    after: {
      cards: (repeated ? 1 : made) + fresh,
      effects: [original, ...extra],
      held: repeated ? '0' : '60',
      spent: String(60 * (Number(repeated) + fresh)),
      unmatched: repeated ? 0 : made,
    },
    final: {
      cards: occurred + fresh,
      effects: [occurred ? 'A7 v1 completed' : 'A7 v1 failed did-not-occur', ...extra],
      held: '0',
      spent: String(60 * (occurred + fresh)),
      unmatched: 0,
    },
  }
}

function purchaseModel({ env, attempt: { first, retry } }) {
  const rolledBack = first === 'stale' || first === 'abort'
  const session = rolledBack ? 'renewed' : 'first'
  const submitted = {
    current: [
      { state: 'submitted' },
      { event: 'submitted', order: 'A' },
      { units: 1, order: 'A' },
      { actor: 'buyer', order: 'A' },
    ],
    history: [
      ['1', env, 'Order', 'run', session],
      ['2', env, 'Event', 'run', session],
      ['3', env, 'Meter', 'run', session],
      ['4', env, 'Audit', 'run', session],
    ],
    receipts: 4,
  }
  const after = structuredClone(submitted)
  if (first === 'advanced') {
    after.current[0].state = 'approved'
    after.history.push(['5', env, 'Order', 'review', 'later'])
    after.receipts = 5
  }
  const replay = {
    rotated: 'same',
    actor: 'idempotency_conflict',
    payload: 'idempotency_conflict',
    revoked: 'forbidden',
    tenant: 'fenced',
    environment: 'fenced',
    generation: 'fenced',
  }
  return {
    first: { stale: 'version_conflict', abort: 'aborted' }[first] ?? 'lost_reply',
    before: rolledBack
      ? { current: [null, null, null, null], history: [], receipts: 0 }
      : submitted,
    restored: true,
    retry: rolledBack ? ['1', '2', '3', '4'] : replay[retry],
    after,
  }
}

function step(state, event) {
  if (state.fenced) return { state, allowed: event === 'fence' }
  if (event === 'fence') {
    const allowed = !state.pending
    return { state: allowed ? { fenced: true, committed: state.committed } : state, allowed }
  }
  const committed = event === 'save' ? 1 : state.committed
  const audited = ['audit', 'ack'].includes(event) ? committed : state.audited
  const delivered = event === 'delivered' || audited ? committed : state.delivered
  const published = ['publish', 'ack'].includes(event) ? committed : state.published
  const pending = committed && !(audited && published) ? 1 : 0
  return {
    state: { committed, delivered, audited, published, pending, fenced: false },
    allowed: true,
  }
}

function batchModel({ failure, retry }) {
  const initial = { committed: '1', receipts: 1, release: 'R1', links: [] }
  const final = { committed: '3', receipts: 3, release: 'R2', links: ['project:1'] }
  const outcome = {
    none: 'committed',
    stale: 'version_conflict',
    head: 'head_conflict',
    collision: 'idempotency_conflict',
    identity: 'mixed_batch_identity',
    abort: 'aborted',
  }[failure]
  return {
    outcome,
    first: failure === 'none' ? final : initial,
    receipts: ['2', '3'],
    replay: ['exact', 'rotated'].includes(retry) ? 'same' : 'idempotency_conflict',
    history: [
      ['1', 'local'],
      ['2', 'local'],
      ['3', 'local'],
    ],
    final,
  }
}

function grantModel({ operation, fault }) {
  const accepted = ['none', 'prefix'].includes(fault)
  const refused = ['missing', 'fork'].includes(fault) ? 'owner_rollback' : 'fenced'
  return {
    result: accepted ? { get: '2', retry: '1', update: '3', ack: 'ack' }[operation] : refused,
    committed: accepted && operation === 'update' ? '3' : '2',
    released: accepted && operation === 'ack' ? '2' : '0',
  }
}

export function ownerProperties(observe) {
  const edges = transitions({
    initial: empty,
    events,
    next: (s, e) => step(s, e).state,
  })
  return prepareProperties([
    {
      name: 'digital-objects',
      contracts: [
        {
          id: 'owner-progress',
          given:
            'every reachable state of an owner with one retriable write and independent acknowledgements',
          when: 'the owner receives a write, delivery, audit, publication, combined acknowledgement or fence',
          then: 'only both proofs release the write, fencing requires no pending work and retirement is permanent',
          domains: { edge: edges },
          model: ({ edge }) => ({ before: edge.state, ...step(edge.state, edge.event) }),
          observe: ({ edge }) => observe([...edge.trace, edge.event]),
        },
        {
          id: 'atomic-retry',
          given: 'a two-step action adding a link and updating the same record',
          when: 'a failed action is corrected and a committed action is retried after losing its response',
          then: 'both steps roll back together or commit once and only session changes preserve the receipts',
          domains: {
            failure: ['none', 'stale', 'head', 'collision', 'identity', 'abort'],
            retry: ['exact', 'rotated', 'actor', 'payload', 'key', 'action'],
          },
          model: batchModel,
          observe: (input) => observe(input, '/batch'),
        },
        {
          id: 'owner-grant',
          given: 'a durable owner with two writes and an independently acknowledged checkpoint',
          when: 'a read, replay, new write or acknowledgement arrives with a changed route or checkpoint',
          then: 'only the original route with a matching current or historical checkpoint permits access',
          domains: {
            operation: ['get', 'retry', 'update', 'ack'],
            fault: [
              'none',
              'prefix',
              'environment',
              'tenant',
              'namespace',
              'branch',
              'variant',
              'owner',
              'object',
              'generation',
              'epoch',
              'missing',
              'fork',
            ],
          },
          model: grantModel,
          observe: (input) => observe(input, '/grant'),
        },
        {
          id: 'owner-backlog',
          given: 'three delivered positions with independently lagging audit and publication',
          when: 'both proofs arrive in either order followed by stale acknowledgements and a fence request',
          then: 'the slower proof determines outstanding work and only an empty backlog permits retirement',
          domains: {
            audited: [0, 1, 2, 3],
            published: [0, 1, 2, 3],
            publicationFirst: [true, false],
          },
          model: ({ audited, published }) => ({
            delivered: 3,
            audited,
            published,
            pending: 3 - Math.min(audited, published),
            retired: audited === 3 && published === 3,
          }),
          observe: (input) => observe(input, '/backlog'),
        },
        {
          id: 'effect-recovery',
          given:
            'one reserved Action whose process stopped before, during or after an outside provider call',
          when: 'a new process retries under a new release, with other arguments, with a fresh key or after a revoked grant',
          then: 'the key has one effect, one outcome and one settlement, and an ambiguous call that cannot be repeated waits for evidence',
          domains: effects,
          model: effectModel,
          observe: (input) => observe(input, '/effect'),
        },
      ],
    },
    {
      name: 'ai-primitives',
      contracts: [
        {
          id: 'lost-owner-reply',
          given:
            'one workflow step writes an order, event, meter and audit entry in one SQLite owner',
          when: 'the process restarts after rollback or a lost reply and the workflow retries with fresh authority',
          then: 'all four records commit once, only the same authorized intent recovers its receipts and later writes survive',
          domains: purchases,
          model: purchaseModel,
          observe: (input) => observe(input, '/purchase'),
        },
      ],
    },
    {
      name: 'digital-tasks',
      contracts: [
        {
          id: 'provider-outcome',
          given: 'a generated result is required before automated work can proceed',
          when: 'workers race to run the same task with a missing, failing, empty or successful provider',
          then: 'only one worker can call the provider and only a real result releases dependent work',
          domains: {
            provider: ['missing', 'offline', 'empty', 'result'],
            callers: [1, 2],
            ready: [false, true],
          },
          model({ provider, callers, ready }) {
            const success = ready && provider === 'result'
            return {
              calls: Number(ready && provider !== 'missing'),
              refused: callers - Number(ready),
              status: !ready ? 'blocked' : success ? 'completed' : 'failed',
              error: ready && !success,
              output: success ? 'reviewed' : null,
              dependent: success ? 'pending' : 'blocked',
            }
          },
          observe: (input) => observe(input, '/task-result'),
        },
        {
          id: 'persisted-retry',
          given: 'a failed task with a retry count and an optional retry limit',
          when: 'one or two workers request another attempt and the task owner restarts',
          then: 'at most one retry consumes the failure, exhausted tasks retain their evidence and accepted retries clear attempt data',
          domains: retries,
          model({ limit, prior, callers }) {
            const allowed = limit === null || prior < limit
            return {
              accepted: allowed ? 1 : 0,
              refused: allowed ? callers - 1 : callers,
              status: allowed ? 'pending' : 'failed',
              count: prior + Number(allowed),
              input: 'proposal',
              error: allowed ? null : 'supplier unavailable',
              progress: allowed ? null : 50,
              started: !allowed,
              finished: !allowed,
            }
          },
          observe: (input) => observe(input, '/retry-state'),
        },
      ],
    },
  ])
}

if (process.argv.includes('--propose'))
  process.stdout.write(
    proposeFeature(
      await ownerProperties(() => {
        throw Error('model only')
      })
    )
  )
