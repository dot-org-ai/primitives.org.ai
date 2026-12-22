import {
  bool,
  check,
  dictionary,
  fields,
  list,
  name,
  nullable,
  parse,
  positive,
  ref,
  same,
} from './wire.js'
import type { Check } from './wire.js'

export type FieldValue = string | number | boolean

/** One revision of a brand's selection. Changing it needs a new ID. */
export interface CatalogRule {
  readonly id: string
  /** The declared set of definitions this rule may read. */
  readonly source: string
  /** Every field must match exactly. A missing field never matches. */
  readonly where: Readonly<Record<string, FieldValue>>
  /** Explicit local choices by capability. They outrank the derived default. */
  readonly exceptions: Readonly<
    Record<
      string,
      { readonly kind: 'exclude' } | { readonly kind: 'price'; readonly amount: string }
    >
  >
}

export interface CatalogItem {
  readonly capability: string
  /** Definition revision. */
  readonly definition: string
  readonly fields: Readonly<Record<string, FieldValue>>
  /** Evidence that the brand may sell this revision. Null while unproven. */
  readonly qualified: string | null
}

export interface CatalogSnapshot {
  readonly id: string
  readonly source: string
  /** Only a complete read can show that something is absent. */
  readonly complete: boolean
  readonly items: readonly CatalogItem[]
  /** Confirmed loss of rights. Effective even in a partial read. */
  readonly revoked: readonly string[]
}

export interface CatalogEntry {
  readonly capability: string
  readonly definition: string
  readonly qualified: string
  readonly rule: string
  readonly snapshot: string
  /** Explicit local price in minor units of the pricing policy's currency. */
  readonly price: string | null
}

export type CatalogEntries = Readonly<Record<string, CatalogEntry>>

export interface CatalogChange {
  readonly capability: string
  readonly decision: 'add' | 'update' | 'keep' | 'hold' | 'remove' | 'exclude'
  readonly reason:
    | 'eligible'
    | 'unchanged'
    | 'partial-read'
    | 'withdrawn'
    | 'revoked'
    | 'unmatched'
    | 'unqualified'
    | 'exception'
}

const scalar$: Check = (value, path) =>
  check(['string', 'number', 'boolean'].includes(typeof value), `Invalid field at ${path}`)
const exception$: Check = (value, path) => {
  const kind = (value as { kind?: unknown } | null)?.kind
  check(kind === 'exclude' || kind === 'price', `Invalid exception at ${path}`)
  fields(kind === 'price' ? { kind: ref, amount: positive } : { kind: ref })(value, path)
}
export const rule$ = fields({
  id: ref,
  source: ref,
  where: dictionary(scalar$),
  exceptions: dictionary(exception$),
})
export const snapshot$ = fields({
  id: ref,
  source: ref,
  complete: bool,
  items: list(
    fields({
      capability: name,
      definition: ref,
      fields: dictionary(scalar$),
      qualified: nullable(ref),
    })
  ),
  revoked: list(ref),
})
const entries$ = dictionary(
  fields({
    capability: ref,
    definition: ref,
    qualified: ref,
    rule: ref,
    snapshot: ref,
    price: nullable(positive),
  })
)

/** Apply one rule revision to one snapshot. Changes are listed in capability order. */
export function selectCatalog(
  current: CatalogEntries,
  selector: CatalogRule,
  read: CatalogSnapshot
): { readonly entries: CatalogEntries; readonly changes: readonly CatalogChange[] } {
  const prior = parse(current, entries$, 'catalog')
  const rule = parse(selector, rule$, 'rule')
  const snapshot = parse(read, snapshot$, 'snapshot')
  check(Object.keys(rule.where).length, 'Empty catalog rule')
  check(rule.source === snapshot.source, 'Snapshot source mismatch')

  const items = new Map<string, CatalogItem>()
  for (const item of snapshot.items) {
    const known = items.get(item.capability)
    check(!known || same(known, item), 'Conflicting catalog items')
    items.set(item.capability, item)
  }
  const matches = (item: CatalogItem) =>
    Object.entries(rule.where).every(
      ([key, value]) => Object.hasOwn(item.fields, key) && item.fields[key] === value
    )

  const entries: Record<string, CatalogEntry> = {}
  const changes: CatalogChange[] = []
  const capabilities = new Set([...Object.keys(prior), ...items.keys()])
  for (const capability of [...capabilities].sort()) {
    const existing = Object.hasOwn(prior, capability) ? prior[capability] : undefined
    const item = items.get(capability)
    const exception = Object.hasOwn(rule.exceptions, capability)
      ? rule.exceptions[capability]
      : undefined
    const note = (decision: CatalogChange['decision'], reason: CatalogChange['reason']) =>
      changes.push({ capability, decision, reason })

    if (snapshot.revoked.includes(capability)) {
      note(existing ? 'remove' : 'exclude', 'revoked')
    } else if (exception?.kind === 'exclude') {
      note(existing ? 'remove' : 'exclude', 'exception')
    } else if (!item) {
      // Absence proves nothing unless the whole source was read.
      if (snapshot.complete) note('remove', 'withdrawn')
      else {
        entries[capability] = existing!
        note('keep', 'partial-read')
      }
    } else if (!matches(item)) {
      if (existing) note('remove', 'unmatched')
    } else if (item.qualified === null) {
      // An unproven new revision leaves the proven one on sale.
      if (existing && existing.definition !== item.definition) entries[capability] = existing
      note(existing?.definition === item.definition ? 'remove' : 'hold', 'unqualified')
    } else {
      const next: CatalogEntry = {
        capability,
        definition: item.definition,
        qualified: item.qualified,
        rule: rule.id,
        snapshot: snapshot.id,
        price: exception?.kind === 'price' ? exception.amount : null,
      }
      const unchanged =
        existing && same({ ...existing, rule: next.rule, snapshot: next.snapshot }, next)
      if (unchanged) {
        entries[capability] = snapshot.complete ? next : existing
        note('keep', 'unchanged')
      } else if (!snapshot.complete) {
        if (existing) entries[capability] = existing
        note('hold', 'partial-read')
      } else {
        entries[capability] = next
        note(existing ? 'update' : 'add', 'eligible')
      }
    }
  }
  return parse({ entries, changes }, () => {}, 'selection')
}
