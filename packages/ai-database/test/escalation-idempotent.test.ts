/**
 * An escalation is recorded once per record, field and proposal text, so a
 * rerun does not grow the queue with duplicates (or undo a decision).
 */

import { describe, it, expect } from 'vitest'
import { createMemoryProvider } from '../src/index.js'
import { recordEscalation, escalationId, ESCALATION_TYPE } from '../src/schema/fuzzy-gate.js'

const entry = {
  noun: 'Vendor',
  operator: '~>' as const,
  fromType: 'Product',
  fromId: 'product_vendor-stripe-com_billing',
  field: 'vendor',
  text: 'Stripe Payments',
  candidates: [{ id: 'vendor_stripe-com', type: 'Vendor', score: 0.7 }],
  verdict: {
    kind: 'quarantine' as const,
    mechanism: 'adjudicator-unavailable',
    confidence: 0.7,
    reason: 'judge band',
  },
}

describe('recordEscalation', () => {
  it('gives the queue row a readable deterministic id', () => {
    expect(escalationId('Product', 'p1', 'vendor', 'Stripe Payments')).toBe(
      'escalation_product_p1_vendor_stripe-payments'
    )
  })

  it('records the same escalation once and leaves a decided row alone', async () => {
    const provider = createMemoryProvider({ mockEmbeddings: false })
    await recordEscalation(provider, entry)
    const id = escalationId(entry.fromType, entry.fromId, entry.field, entry.text)
    await provider.update(ESCALATION_TYPE, id, { status: 'resolved' })

    await recordEscalation(provider, entry)

    const rows = await provider.list(ESCALATION_TYPE)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ $id: id, status: 'resolved', noun: 'Vendor' })
  })
})
