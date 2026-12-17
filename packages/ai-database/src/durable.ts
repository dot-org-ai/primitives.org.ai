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
import type { DBProvider } from './schema/provider.js'
import type { ListOptions, SearchOptions } from './schema/types.js'

type Data = Record<string, unknown>
type Input = Omit<Command, 'actor' | 'session'>
type Reservation = Pick<Input, 'act' | 'step' | 'key'> & { order: string }
type Scalar = string | number | boolean | null
type DocumentRow = Head & { type: string; id: string; deleted: 0 | 1; data: string }
type EdgeRow = Head & { type: string; id: string; deleted: 0 | 1; verb: string; ref: string }

export type DurableQuery = { type?: string; includeDeleted?: boolean } & (
  | { kind: 'point'; id: string }
  | { kind: 'where'; where: Record<string, Scalar> }
  | { kind: 'outgoing'; id?: string; verb?: string }
  | { kind: 'incoming'; target?: string; verb?: string; match?: 'exact' | 'base' | 'domain' }
)

export interface SnapshotOptions {
  asOf?: string[]
  atLeast?: Head[]
}

export interface DurableAnswer {
  pins: { scope: Scope; heads: Head[]; commit: string }[]
  rows: (DocumentRow | EdgeRow)[]
}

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

function entity(row: Pick<DocumentRow, 'type' | 'id' | 'data'>): Data {
  const data = JSON.parse(row.data, (_, value) => safeNumber(value))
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

function filter(where: Data = {}): Record<string, Scalar> {
  for (const value of Object.values(where)) {
    if (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) {
      throw Error('unsupported_predicate')
    }
    safeNumber(value)
  }
  return where as Record<string, Scalar>
}

function windowed(
  rows: Data[],
  { orderBy, order, offset = 0, limit = rows.length }: ListOptions
): Data[] {
  if (![limit, offset].every((v) => Number.isSafeInteger(v) && v >= 0))
    throw Error('invalid_pagination')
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
  #commit?: string
  #first: Promise<DurableAnswer> | undefined

  constructor(options: DurableOptions, snapshot?: SnapshotOptions) {
    validateScope(options.scope)
    this.#scope = structuredClone(options.scope)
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
        generations: Object.fromEntries(this.#generations),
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

  async #read(query: DurableQuery, options: SnapshotOptions): Promise<DurableAnswer> {
    // Never send a foreign scope's receipt to this projection.
    for (const receipt of options.atLeast ?? []) this.#check(receipt)
    const answer = await this.#client.query([this.#scope], query, options)
    const pin = answer.pins[0]
    if (
      answer.pins.length !== 1 ||
      !pin ||
      !pin.commit ||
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
    const covered = (row: Head) => {
      const head = heads.get(row.owner)
      if (
        !head ||
        routeKey(row) !== routeKey(head) ||
        BigInt(row.seq) > BigInt(head.seq) ||
        (row.seq === head.seq && row.digest !== head.digest)
      )
        throw Error('incomplete_snapshot')
    }
    for (const receipt of options.atLeast ?? []) covered(receipt)
    for (const row of answer.rows) {
      this.#check(row, this.#route(row.type, row.id))
      covered(row)
      if (
        (query.type && query.type !== row.type) ||
        ('id' in query && query.id !== undefined && query.id !== row.id) ||
        (!query.includeDeleted && row.deleted)
      )
        throw Error('unexpected_row')
    }
    return answer
  }

  async query(query: DurableQuery): Promise<DurableAnswer> {
    if (!this.#snapshot) throw Error('snapshot_required')
    if (this.#first) await this.#first
    if (this.#commit) return this.#read(query, { asOf: [this.#commit] })
    this.#first = this.#read(query, this.#snapshot)
    try {
      const answer = await this.#first
      this.#commit = answer.pins[0]!.commit
      return answer
    } finally {
      this.#first = undefined
    }
  }

  async #current(type: string, id: string, writing = false): Promise<Version | null> {
    if (this.#snapshot) throw Error('read_only_snapshot')
    const owner = this.#route(type, id)
    const row = await this.#client.owner(this.#scope, owner).get(type, id)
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
    const { rows } = await this.query({ kind: 'point', type, id })
    if (rows.length > 1) throw Error('ambiguous_point')
    const row = rows[0]
    if (!row) return null
    if (!('data' in row)) throw Error('unexpected_row')
    return entity(row)
  }

  async #matching(type: string, options: ListOptions): Promise<Data[]> {
    const { rows } = await this.query({ kind: 'where', type, where: filter(options.where) })
    return rows.map((row) => {
      if (!('data' in row)) throw Error('unexpected_row')
      return entity(row)
    })
  }

  async list(type: string, options: ListOptions = {}) {
    return windowed(await this.#matching(type, options), options)
  }

  async search(type: string, query: string, options: SearchOptions = {}) {
    if (options.minScore !== undefined) throw Error('unsupported_score')
    const lower = query.toLowerCase()
    const rows = (await this.#matching(type, options)).filter((row) =>
      (options.fields ?? Object.keys(row)).some((field) => {
        const value = row[field]
        return typeof value === 'string' && value.toLowerCase().includes(lower)
      })
    )
    return windowed(rows, options)
  }

  async related(type: string, id: string, verb: string) {
    const { rows } = await this.query({ kind: 'outgoing', type, id, verb })
    const data: Data[] = []
    for (const row of rows) {
      if (!('ref' in row)) throw Error('unexpected_row')
      const match = /^entity:([^:]+):([^:]+)$/.exec(row.ref)
      if (!match) throw Error('external_reference_use_query')
      const target = await this.get(decodeURIComponent(match[1]!), decodeURIComponent(match[2]!))
      if (target) data.push(target)
    }
    return data
  }

  /** Use an explicit action ID, key and step when callers may retry after losing a response. */
  async mutate(input: Input) {
    if (this.#snapshot) throw Error('read_only_snapshot')
    const owner = this.#route(input.type, input.id)
    // Never advance a retry to a generation discovered by a fresh read.
    // An explicit expected head can also fence a one-off conditional command.
    const generation = this.#generations.get(owner) ?? input.expectedHead?.gen ?? 1
    if (input.expectedHead) {
      this.#check(input.expectedHead, owner)
      if (input.expectedHead.gen !== generation) throw Error('stale_generation')
    }
    const receipt = await this.#client.owner(this.#scope, owner).mutate(input, generation)
    this.#check(receipt, owner)
    if (receipt.gen !== generation) throw Error('stale_generation')
    if (receipt.key !== input.key || receipt.act !== input.act || receipt.step !== input.step) {
      throw Error('unexpected_receipt')
    }
    return receipt
  }

  reserve(type: string, id: string, { order, key, act, step }: Reservation) {
    return this.mutate({ type, id, event: 'reserve', reserve: { order }, key, act, step })
  }

  async create(type: string, id: string | undefined, values: Data) {
    id ??= crypto.randomUUID()
    const data = payload(values)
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
    const prior = await this.#current(type, id, true)
    if (!prior) throw new EntityNotFoundError(type, id, 'update')
    const data = payload({ ...entity(prior), ...patch })
    await this.mutate({ type, id, event: 'update', expected: prior.seq, data, ...action() })
    return entity({ type, id, data })
  }

  async delete(type: string, id: string) {
    const prior = await this.#current(type, id, true)
    if (!prior) return false
    await this.mutate({ type, id, event: 'delete', deleted: 1, expected: prior.seq, ...action() })
    return true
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
