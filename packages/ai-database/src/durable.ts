import {
  routeKey,
  scopeKey,
  validateHead,
  validateScope,
  verifyVersion,
  type Command,
  type Head,
  type Receipt,
  type Scope,
  type Version,
} from 'digital-objects/durable-contract'
import { EntityAlreadyExistsError, EntityNotFoundError } from './errors.js'
import { updateEntity } from './merge-entity.js'
import { rejectPrototypeKeys } from './validation.js'
import type { DBProvider, ListOptions, SearchOptions } from './schema/provider-contract.js'

type Data = Record<string, unknown>
type Input = Omit<Command, 'actor' | 'session'>
type Reservation = Pick<Input, 'act' | 'step' | 'key'> & { order: string }
type Scalar = string | number | boolean | null
type DocumentRow = Head & { type: string; id: string; deleted: 0 | 1; data: string }
type EdgeRow = Head & { type: string; id: string; deleted: 0 | 1; verb: string; ref: string }

type Query<Value> = { type?: string; includeDeleted?: boolean } & (
  | { kind: 'point'; id: string }
  | { kind: 'where'; where: Record<string, Value> }
  | { kind: 'outgoing'; id?: string; verb?: string }
  | { kind: 'incoming'; target?: string; verb?: string; match?: 'exact' | 'base' | 'domain' }
)
export type DurableQuery = Query<Scalar>

export interface SnapshotOptions {
  asOf?: string[]
  atLeast?: Head[]
}

export interface DurableAnswer {
  pins: { scope: Scope; heads: Head[]; commit: string }[]
  rows: (DocumentRow | EdgeRow)[]
}

type CheckedAnswer = { answer: DurableAnswer; documents: Data[]; refs: string[] }

/** Structural port. The adapter never imports a Worker, DB runtime or credentials. */
export interface DurableClient {
  owner(
    scope: Scope,
    owner: string
  ): {
    mutate(input: Input, generation?: number): Promise<Receipt>
    get(type: string, id: string): Promise<Version | null>
  }
  query(scopes: Scope[], query: DurableQuery, options?: SnapshotOptions): Promise<DurableAnswer>
}

export interface DurableOptions {
  client: DurableClient
  scope: Scope
  route(type: string, id: string): string
  /** Pin writes by stable owner. Supply the verified generation from a restore
   * to a new provider. The original instance keeps its prior retry boundary. */
  generations?: Readonly<Record<string, number>>
}

function safeNumber(value: unknown) {
  if (
    typeof value === 'number' &&
    (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))
  ) {
    throw Error('unsafe_number')
  }
  return value
}

function payload(data: Data): string {
  const { $id: _id, $type: _type, ...values } = data
  return JSON.stringify(values, (_, value) => safeNumber(value))
}

function record(value: unknown): value is Data {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function entity(row: Pick<DocumentRow, 'type' | 'id' | 'data'>): Data {
  let data: unknown
  try {
    data = JSON.parse(row.data, (_, value) => safeNumber(value))
  } catch (error) {
    // Parser diagnostics can contain private document text.
    if (error instanceof SyntaxError) throw Error('invalid_data')
    throw error
  }
  if (!record(data)) throw Error('invalid_data')
  return { ...data, $id: row.id, $type: row.type }
}

function action() {
  const key = crypto.randomUUID()
  return { key, act: key, step: 0 }
}

/** Typed local references never split IDs on ':' or '/'. External URL links use raw refs. */
export function entityRef(type: string, id: string): string {
  if (!type || !id) throw Error('invalid_reference')
  return 'entity:' + encodeURIComponent(type) + ':' + encodeURIComponent(id)
}

function nonempty(value: unknown) {
  return typeof value === 'string' && value.length > 0
}

function validateQuery(query: Query<unknown>): asserts query is DurableQuery {
  if (
    !record(query) ||
    !['point', 'where', 'outgoing', 'incoming'].includes(query.kind) ||
    (query.type !== undefined && !nonempty(query.type)) ||
    (query.includeDeleted !== undefined && typeof query.includeDeleted !== 'boolean') ||
    ((query.kind === 'point' || 'id' in query) && !nonempty(query.id)) ||
    ('verb' in query && !nonempty(query.verb)) ||
    ('target' in query && !nonempty(query.target)) ||
    ('match' in query && !['exact', 'base', 'domain'].includes(query.match))
  ) {
    throw Error('invalid_query')
  }
  if (query.kind !== 'where') return
  if (!record(query.where)) throw Error('unsupported_predicate')
  for (const value of Object.values(query.where)) {
    if (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) {
      throw Error('unsupported_predicate')
    }
    safeNumber(value)
  }
}

function windowed(
  rows: Data[],
  { orderBy, order, offset = 0, limit = rows.length }: ListOptions
): Data[] {
  if (![limit, offset].every((v) => Number.isSafeInteger(v) && v >= 0))
    throw Error('invalid_pagination')
  if (![undefined, 'asc', 'desc'].includes(order)) throw Error('unsupported_order')
  if (orderBy) {
    rows.sort((a, b) => {
      const x = a[orderBy]
      const y = b[orderBy]
      if (x === y) return 0
      const direction = order === 'desc' ? -1 : 1
      if (x == null || y == null) return x == null ? -direction : direction
      if (typeof x !== typeof y || typeof x === 'object') throw Error('unsupported_order')
      return x < y ? -direction : direction
    })
  }
  return rows.slice(offset, offset + limit)
}

export class DurableProvider implements DBProvider {
  readonly #client: DurableClient
  readonly #scope: Scope
  readonly #route: DurableOptions['route']
  readonly #generations: ReadonlyMap<string, number>
  readonly #snapshot?: SnapshotOptions
  #pin?: DurableAnswer['pins'][number]
  #first: Promise<CheckedAnswer> | undefined

  constructor(options: DurableOptions, snapshot?: SnapshotOptions) {
    this.#scope = structuredClone(options.scope)
    validateScope(this.#scope)
    this.#client = options.client
    this.#route = options.route
    this.#generations = new Map(Object.entries(options.generations ?? {}))
    for (const [owner, generation] of this.#generations) {
      if (
        !owner ||
        !Number.isSafeInteger(generation) ||
        generation < 1 ||
        generation > 0xffffffff
      ) {
        throw Error('invalid_generation')
      }
    }
    if (snapshot) this.#snapshot = structuredClone(snapshot)
  }

  /** Pin all reads, including lazy relationship hydration, to the first successful query. */
  snapshot(options: SnapshotOptions = {}): DurableProvider {
    return new DurableProvider(
      {
        client: this.#client,
        scope: this.#scope,
        route: this.#route,
      },
      options
    )
  }

  #check(head: Head, owner?: string) {
    validateHead(head)
    if (scopeKey(head) !== scopeKey(this.#scope) || (owner !== undefined && owner !== head.owner)) {
      throw Error('scope_mismatch')
    }
  }

  #coverage(pins: DurableAnswer['pins'], options: SnapshotOptions) {
    const pin = Array.isArray(pins) && pins.length === 1 ? pins[0] : undefined
    if (
      !pin?.scope ||
      !Array.isArray(pin.heads) ||
      !nonempty(pin.commit) ||
      scopeKey(pin.scope) !== scopeKey(this.#scope) ||
      (options.asOf && (options.asOf.length !== 1 || options.asOf[0] !== pin.commit))
    ) {
      throw Error('scope_mismatch')
    }
    const heads = new Map<string, Head>()
    for (const head of pin.heads) {
      this.#check(head)
      if (heads.has(head.owner)) throw Error('duplicate_owner')
      heads.set(head.owner, head)
    }
    const covered = (row: Head, exact = false) => {
      const head = heads.get(row.owner)
      if (
        !head ||
        routeKey(row) !== routeKey(head) ||
        (exact && row.seq !== head.seq) ||
        BigInt(row.seq) > BigInt(head.seq) ||
        (row.seq === head.seq && row.digest !== head.digest)
      )
        throw Error('incomplete_snapshot')
    }
    // The first read establishes receipt coverage. Later reads must match
    // that entire set of owner heads, regardless of query or row order.
    for (const receipt of options.atLeast ?? []) covered(receipt)
    if (this.#pin) {
      if (heads.size !== this.#pin.heads.length) throw Error('incomplete_snapshot')
      for (const head of this.#pin.heads) covered(head, true)
    }
    return covered
  }

  async #read(query: DurableQuery, options: SnapshotOptions): Promise<CheckedAnswer> {
    // Never send a foreign scope's receipt to this projection.
    for (const receipt of options.atLeast ?? []) this.#check(receipt)
    const predicates = query.kind === 'where' ? Object.entries(query.where) : []
    // An in-process client can echo any of these objects in the raw answer.
    // Keep the provider's scope and the values used for validation private.
    const answer = await this.#client.query(
      [{ ...this.#scope }],
      structuredClone(query),
      structuredClone(options)
    )
    const covered = this.#coverage(answer.pins, options)
    if (!Array.isArray(answer.rows)) throw Error('unexpected_row')
    if (query.kind === 'point' && query.type !== undefined && answer.rows.length > 1) {
      throw Error('ambiguous_point')
    }
    // The projection defines base and domain matching. Exact references are opaque.
    const exactTarget =
      query.kind === 'incoming' && (query.match ?? 'exact') === 'exact' ? query.target : undefined
    const documents: Data[] = []
    const refs: string[] = []
    for (const row of answer.rows) {
      if (
        row.seq === '0' ||
        !nonempty(row.type) ||
        !nonempty(row.id) ||
        (query.type !== undefined && query.type !== row.type) ||
        ('id' in query && query.id !== undefined && query.id !== row.id) ||
        (row.deleted !== 0 && !(query.includeDeleted && row.deleted === 1))
      )
        throw Error('unexpected_row')
      this.#check(row, this.#route(row.type, row.id))
      covered(row)
      if (query.kind === 'point' || query.kind === 'where') {
        if (!('data' in row) || typeof row.data !== 'string' || 'ref' in row || 'verb' in row)
          throw Error('unexpected_row')
        const empty = row.deleted && row.data === ''
        const doc: Data = empty ? { $id: row.id, $type: row.type } : entity(row)
        if (predicates.some(([key, value]) => doc[key] !== value)) throw Error('unexpected_row')
        if (!empty) documents.push(doc)
      } else {
        if (
          !('ref' in row) ||
          !nonempty(row.ref) ||
          !nonempty(row.verb) ||
          (query.verb !== undefined && query.verb !== row.verb) ||
          (exactTarget !== undefined && exactTarget !== row.ref)
        )
          throw Error('unexpected_row')
        refs.push(row.ref)
      }
    }
    return { answer, documents, refs }
  }

  async #query(request: Query<unknown>): Promise<CheckedAnswer> {
    if (!this.#snapshot) throw Error('snapshot_required')
    // Capture scalar fields before a concurrent read can suspend this one.
    const query = { ...request }
    if (query.kind === 'where' && record(query.where)) query.where = { ...query.where }
    validateQuery(query)
    if (this.#first) await this.#first
    if (this.#pin) return this.#read(query, { asOf: [this.#pin.commit] })
    this.#first = this.#read(query, this.#snapshot)
    try {
      const result = await this.#first
      this.#pin = structuredClone(result.answer.pins[0]!)
      return result
    } finally {
      this.#first = undefined
    }
  }

  async query(query: DurableQuery): Promise<DurableAnswer> {
    return (await this.#query(query)).answer
  }

  async #current(type: string, id: string, writing = false): Promise<Version | null> {
    if (this.#snapshot) throw Error('read_only_snapshot')
    const owner = this.#route(type, id)
    const row = await this.#client.owner({ ...this.#scope }, owner).get(type, id)
    if (!row) return null
    verifyVersion(row)
    this.#check(row, owner)
    if (writing && row.gen !== (this.#generations.get(owner) ?? 1)) throw Error('stale_generation')
    if (row.type !== type || row.id !== id) throw Error('unexpected_row')
    return row.deleted ? null : row
  }

  async get(type: string, id: string): Promise<Data | null> {
    if (!this.#snapshot) {
      const row = await this.#current(type, id)
      return row ? entity(row) : null
    }
    const { documents } = await this.#query({ kind: 'point', type, id })
    return documents[0] ?? null
  }

  async #matching(type: string, { where = {} }: ListOptions): Promise<Data[]> {
    return (await this.#query({ kind: 'where', type, where })).documents
  }

  async list(type: string, { ...options }: ListOptions = {}) {
    return windowed(await this.#matching(type, options), options)
  }

  async search(type: string, query: string, { fields, ...options }: SearchOptions = {}) {
    if (options.minScore !== undefined) throw Error('unsupported_score')
    const lower = query.toLowerCase()
    const searchFields = fields?.slice()
    const rows = (await this.#matching(type, options)).filter((row) =>
      (searchFields ?? Object.keys(row)).some((field) => {
        const value = row[field]
        return typeof value === 'string' && value.toLowerCase().includes(lower)
      })
    )
    return windowed(rows, options)
  }

  async related(type: string, id: string, verb: string) {
    const { refs } = await this.#query({ kind: 'outgoing', type, id, verb })
    const data: Data[] = []
    for (const ref of refs) {
      const match = /^entity:([^:]+):([^:]+)$/.exec(ref)
      if (!match) throw Error('external_reference_use_query')
      const target = await this.get(decodeURIComponent(match[1]!), decodeURIComponent(match[2]!))
      if (target) data.push(target)
    }
    return data
  }

  /** Use an explicit action ID, key and step when callers may retry after losing a response. */
  async mutate(request: Input) {
    if (this.#snapshot) throw Error('read_only_snapshot')
    rejectPrototypeKeys(request)
    const input = structuredClone(request)
    const { key, act, step, expectedHead } = input
    const owner = this.#route(input.type, input.id)
    // Never advance a retry to a generation discovered by a fresh read.
    // An explicit expected head can also fence a one-off conditional command.
    const generation = this.#generations.get(owner) ?? expectedHead?.gen ?? 1
    let next: { route: string; seq: string } | undefined
    if (expectedHead) {
      this.#check(expectedHead, owner)
      if (expectedHead.gen !== generation) throw Error('stale_generation')
      // Retries return the original successor, even if the journal has advanced.
      // Capture it before the client can mutate the command.
      next = { route: routeKey(expectedHead), seq: (BigInt(expectedHead.seq) + 1n).toString() }
    }
    const receipt = await this.#client.owner({ ...this.#scope }, owner).mutate(input, generation)
    this.#check(receipt, owner)
    if (receipt.gen !== generation) throw Error('stale_generation')
    if (
      receipt.seq === '0' ||
      (next && (routeKey(receipt) !== next.route || receipt.seq !== next.seq)) ||
      receipt.key !== key ||
      receipt.act !== act ||
      receipt.step !== step
    ) {
      throw Error('unexpected_receipt')
    }
    return receipt
  }

  reserve(type: string, id: string, { order, key, act, step }: Reservation) {
    return this.mutate({ type, id, event: 'reserve', reserve: { order }, key, act, step })
  }

  async create(type: string, id: string | undefined, values: Data) {
    rejectPrototypeKeys(values)
    id ??= crypto.randomUUID()
    const now = new Date().toISOString()
    const data = payload({ ...values, createdAt: now, updatedAt: now })
    try {
      await this.mutate({ type, id, event: 'create', expected: '0', data, ...action() })
    } catch (error) {
      if (error instanceof Error && error.message === 'version_conflict') {
        throw new EntityAlreadyExistsError(type, id, 'create', error)
      }
      throw error
    }
    return entity({ type, id, data })
  }

  async update(type: string, id: string, patch: Data) {
    rejectPrototypeKeys(patch)
    const changes = structuredClone(patch)
    const prior = await this.#current(type, id, true)
    if (!prior) throw new EntityNotFoundError(type, id, 'update')
    const data = payload(updateEntity(entity(prior), changes))
    await this.mutate({ type, id, event: 'update', expected: prior.seq, data, ...action() })
    return entity({ type, id, data })
  }

  async delete(type: string, id: string) {
    const prior = await this.#current(type, id, true)
    if (!prior) return false
    await this.mutate({ type, id, event: 'delete', deleted: 1, expected: prior.seq, ...action() })
    return true
  }

  /** An id cannot be created twice, even after a delete, so what create() made is still its own */
  async undoCreate(type: string, id: string): Promise<void> {
    await this.delete(type, id)
  }

  async link(type: string, id: string, verb: string, ref: string, deleted: 0 | 1 = 0) {
    const prior = await this.#current(type, id, true)
    if (!prior) throw new EntityNotFoundError(type, id, 'relate')
    return this.mutate({
      type,
      id,
      event: deleted ? 'unlink' : 'link',
      expected: prior.seq,
      rels: [{ verb, ref, deleted }],
      ...action(),
    })
  }

  async relate(
    type: string,
    id: string,
    verb: string,
    toType: string,
    toId: string,
    metadata?: { matchMode?: 'exact' | 'fuzzy'; similarity?: number; matchedType?: string }
  ) {
    if (
      metadata &&
      (metadata.matchMode === 'fuzzy' ||
        metadata.similarity !== undefined ||
        metadata.matchedType !== undefined)
    )
      throw Error('unsupported_edge_metadata')
    await this.link(type, id, verb, entityRef(toType, toId))
  }

  async unrelate(type: string, id: string, verb: string, toType: string, toId: string) {
    await this.link(type, id, verb, entityRef(toType, toId), 1)
  }
}

export function createDurableProvider(options: DurableOptions) {
  return new DurableProvider(options)
}
