/**
 * Dispute records and their storage port.
 *
 * A dispute is a set of records that are each written once. The case state is
 * derived from the records present, so a missing decision stays missing after
 * a restart and two writers cannot both decide.
 *
 * @packageDocumentation
 */

import { isEntityExistsError, type DBResult, type DatabaseSchema } from 'ai-database'
import type { Money, RefundContractRef } from 'business-as-code/finance'
import type { ThingRef } from 'digital-objects'

import { snapshot } from '../service/reverify-policy.js'
import type { WorkerRef } from './invoke-opts.js'

// ============================================================================
// Records
// ============================================================================

/** Terms in force when the service was invoked. Later edits do not apply. */
export interface DisputeTerms {
  /** A refund requires a refund contract. */
  refundContract?: RefundContractRef
  /** Largest refund. Absent when the contract had no headline amount. */
  amount?: Money
}

/** The buyer's claim against one invocation. */
export interface ServiceDispute {
  readonly $id: string
  readonly $type: 'ServiceDispute'
  readonly invocationRef: string
  readonly serviceRef: string
  readonly tenantRef?: string
  /** Buyer, seller, caller and service. None of them may decide. */
  readonly parties: readonly WorkerRef[]
  readonly terms: DisputeTerms
  /** Milliseconds a reviewer has to decide each review. */
  readonly reviewWindow: number
  readonly openedAt: string
}

/** One bounded request for a reviewer. An expired review needs a new request. */
export interface DisputeReview {
  readonly $id: string
  readonly $type: 'DisputeReview'
  readonly disputeRef: string
  readonly reason: string
  readonly requestedAt: string
  /** A decision at or after this instant is rejected. */
  readonly expiresAt: string
}

export type DisputeRemedy = { kind: 'refund'; amount: Money } | { kind: 'no-refund' }

/** A reviewer's ruling as submitted to {@link decideDispute}. */
export interface DisputeDecisionInput {
  /** `$id` of the {@link DisputeReview} being answered. */
  reviewRef: string
  /** Reviewer. The host authenticates this identity before calling. */
  decidedBy: WorkerRef
  /** Distinct references to what the reviewer relied on. */
  evidence: ThingRef[]
  rationale: string
  remedy: DisputeRemedy
}

/** The only ruling on a dispute. */
export interface DisputeDecision extends Readonly<DisputeDecisionInput> {
  readonly $id: string
  readonly $type: 'DisputeDecision'
  readonly disputeRef: string
  readonly decidedAt: string
}

/** Proof that the refund ordered by the decision was paid. */
export interface DisputeReceipt {
  readonly $id: string
  readonly $type: 'DisputeReceipt'
  readonly disputeRef: string
  readonly receiptRef: ThingRef
  readonly recordedAt: string
}

/** Binds a receipt to one dispute so that it cannot settle another. */
export interface DisputeReceiptClaim {
  readonly $id: string
  readonly $type: 'DisputeReceiptClaim'
  readonly disputeRef: string
}

export type DisputeRecord =
  | ServiceDispute
  | DisputeReview
  | DisputeDecision
  | DisputeReceipt
  | DisputeReceiptClaim

// ============================================================================
// Port
// ============================================================================

export interface DisputeRepo {
  /**
   * Store the record unless its `$id` exists, and return the stored record.
   * The check and the write must be atomic across processes.
   */
  insert<T extends DisputeRecord>(record: T): Promise<T>

  /** Fetch by `$id`. Resolves to `undefined` when absent. */
  get(id: string): Promise<DisputeRecord | undefined>
}

/** Process-local default. Configure a durable repo to survive a restart. */
export class InMemoryDisputeRepo implements DisputeRepo {
  private readonly records = new Map<string, DisputeRecord>()

  async insert<T extends DisputeRecord>(record: T): Promise<T> {
    if (!this.records.has(record.$id)) this.records.set(record.$id, snapshot(record))
    return snapshot(this.records.get(record.$id)) as T
  }

  async get(id: string): Promise<DisputeRecord | undefined> {
    return snapshot(this.records.get(id))
  }
}

// ============================================================================
// ai-database adapter
// ============================================================================

/** Spread into the schema passed to `DB()` to enable {@link AiDatabaseDisputeRepo}. */
export const DisputeRepoSchema = {
  DisputeRecord: { recordId: 'string', kind: 'string', record: 'string' },
} as const satisfies DatabaseSchema

type DisputeDB = DBResult<DatabaseSchema> | DBResult<typeof DisputeRepoSchema>['db']

// Receipt references are arbitrary text. Providers restrict entity ID syntax and length.
async function entityKey(id: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id))
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0'))
  return 'dispute_' + hex.join('')
}

// Money amounts are bigints, which JSON cannot represent.
function encode(record: DisputeRecord): string {
  return JSON.stringify(record, (_key, value) =>
    typeof value === 'bigint' ? { $bigint: value.toString() } : value
  )
}

function decode(record: string): DisputeRecord {
  return JSON.parse(record, (_key, value) =>
    typeof value?.$bigint === 'string' ? BigInt(value.$bigint) : value
  )
}

/**
 * `ai-database`-backed {@link DisputeRepo}. The provider's `create` must
 * reject an existing ID atomically.
 */
export class AiDatabaseDisputeRepo implements DisputeRepo {
  constructor(private readonly db: DisputeDB) {}

  private get rows() {
    const rows = this.db['DisputeRecord'] as
      | {
          get(key: string): PromiseLike<{ recordId?: unknown; record?: unknown } | null>
          create(key: string, data: Record<string, unknown>): PromiseLike<unknown>
        }
      | undefined
    if (!rows) {
      throw new Error(
        "AiDatabaseDisputeRepo: DB instance has no 'DisputeRecord' entity. " +
          'Did you spread `DisputeRepoSchema` into your DB() schema?'
      )
    }
    return rows
  }

  async insert<T extends DisputeRecord>(record: T): Promise<T> {
    const { $id, $type } = record
    const data = { recordId: $id, kind: $type, record: encode(record) }
    try {
      await this.rows.create(await entityKey($id), data)
    } catch (error) {
      if (!isEntityExistsError(error)) throw error
    }
    const stored = await this.get($id)
    if (!stored) throw new Error(`Dispute record ${$id} is missing after its write.`)
    return stored as T
  }

  async get(id: string): Promise<DisputeRecord | undefined> {
    const row = await this.rows.get(await entityKey(id))
    if (!row) return undefined
    if (row.recordId !== id || typeof row.record !== 'string') {
      throw new Error(`Dispute record ${id} is corrupt.`)
    }
    return decode(row.record)
  }
}
