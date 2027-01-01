/** Entity as RDB returns it */
interface RDBEntity {
  id: string
  type: string
  [key: string]: unknown
}

interface Row {
  id: string
  type: string
  data: string
  created_at: string
  updated_at: string
}

interface Page {
  limit?: number
  offset?: number
  orderBy?: string
  order?: 'asc' | 'desc'
}

const SORTABLE = ['id', 'created_at', 'updated_at'] as const

function toEntity({ data, id, type, created_at, updated_at }: Row): RDBEntity {
  return { ...JSON.parse(data), id, type, _created_at: created_at, _updated_at: updated_at }
}

function select(rows: Row[], { limit = 100, offset = 0, orderBy, order }: Page = {}): RDBEntity[] {
  // Any other column falls back to created_at without an error
  const column = SORTABLE.find((name) => name === orderBy) ?? 'created_at'
  const direction = order === 'asc' ? 1 : -1
  return [...rows]
    .sort((a, b) => (a[column] < b[column] ? -direction : a[column] > b[column] ? direction : 0))
    .slice(offset, offset + limit)
    .map(toEntity)
}

/**
 * An in-memory stand-in for the `RDB` class of the separate rdb repository.
 *
 * It keeps the limits of the real class on SQLite: records are stored as JSON, an id is unique
 * across types, reads return 100 rows unless told otherwise, only the id and timestamp columns
 * sort, and `$regex` fails. in-memory-rdb.test.ts checks both classes against the same list. Name
 * and id validation is left out.
 */
export class InMemoryRDB {
  private rows = new Map<string, Row>()
  private relations: Array<{ from: string; relation: string; to: string }> = []
  private created = 0

  private ofType(type: string): Row[] {
    return [...this.rows.values()].filter((row) => row.type === type)
  }

  async get(type: string, id: string): Promise<RDBEntity | null> {
    const row = this.rows.get(id)
    return row?.type === type ? toEntity(row) : null
  }

  async list(type: string, options?: Page): Promise<RDBEntity[]> {
    return select(this.ofType(type), options)
  }

  /** Supports equality only. Every operator is rejected, `$regex` with SQLite's own message. */
  async search(
    type: string,
    filter: Record<string, unknown>,
    options?: Page
  ): Promise<RDBEntity[]> {
    for (const condition of Object.values(filter)) {
      if (condition === null || typeof condition !== 'object') continue
      throw new Error(
        '$regex' in condition
          ? 'no such function: REGEXP'
          : `InMemoryRDB does not implement ${JSON.stringify(condition)}`
      )
    }
    const matches = this.ofType(type).filter((row) => {
      const data = JSON.parse(row.data)
      return Object.entries(filter).every(([field, value]) => data[field] === value)
    })
    return select(matches, options)
  }

  async create(type: string, data: Record<string, unknown>, id?: string): Promise<RDBEntity> {
    const entityId = id || `generated_${++this.created}`
    if (this.rows.has(entityId)) throw new Error('UNIQUE constraint failed: _data.id')

    const now = new Date().toISOString()
    this.rows.set(entityId, {
      id: entityId,
      type,
      data: JSON.stringify(data),
      created_at: now,
      updated_at: now,
    })
    return { id: entityId, type, ...data, _created_at: now, _updated_at: now }
  }

  async update(type: string, id: string, data: Record<string, unknown>): Promise<RDBEntity> {
    const row = this.rows.get(id)
    if (row?.type !== type) throw new Error(`Entity not found: ${type}/${id}`)

    const merged = { ...JSON.parse(row.data), ...data }
    const now = new Date().toISOString()
    this.rows.set(id, { ...row, data: JSON.stringify(merged), updated_at: now })
    return { id, type, ...merged, _created_at: row.created_at, _updated_at: now }
  }

  async delete(type: string, id: string): Promise<void> {
    if (this.rows.get(id)?.type === type) this.rows.delete(id)
    this.relations = this.relations.filter(({ from, to }) => from !== id && to !== id)
  }

  async relate(_fromType: string, from: string, relation: string, _toType: string, to: string) {
    await this.unrelate(_fromType, from, relation, _toType, to)
    this.relations.push({ from, relation, to })
  }

  async unrelate(_fromType: string, from: string, relation: string, _toType: string, to: string) {
    this.relations = this.relations.filter(
      (edge) => edge.from !== from || edge.relation !== relation || edge.to !== to
    )
  }

  async related(
    _type: string,
    id: string,
    relation: string,
    {
      direction = 'outgoing',
      limit = 100,
      offset = 0,
    }: { direction?: 'outgoing' | 'incoming' | 'both'; limit?: number; offset?: number } = {}
  ): Promise<RDBEntity[]> {
    const edges = this.relations.filter((edge) => edge.relation === relation)
    const outgoing = edges.filter((edge) => edge.from === id).map((edge) => edge.to)
    const incoming = edges.filter((edge) => edge.to === id).map((edge) => edge.from)
    const ids = { outgoing, incoming, both: [...outgoing, ...incoming] }[direction]
    // Ids without an entity take up room on the page
    return ids.slice(offset, offset + limit).flatMap((relatedId) => {
      const row = this.rows.get(relatedId)
      return row ? [toEntity(row)] : []
    })
  }
}
