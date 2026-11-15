/**
 * Provenance: where one field's value came from.
 *
 * The design's rule is that every value carries its source: page URL, quote,
 * date fetched, the step that wrote it and that step's version. This is the
 * smallest shape for it, per (record, field). A provider that stores it
 * implements {@link ProvenanceStore}; the TSV provider keeps it in a sidecar
 * `<type>.prov.tsv` so the main file stays readable.
 *
 * @packageDocumentation
 */

/** Where one field's value came from. Every part is optional; blank is allowed. */
export interface Provenance {
  /** The page the value was read from. */
  sourceUrl?: string
  /** The words on that page the value rests on. */
  quote?: string
  /** When the page was fetched (ISO date or date-time). */
  date?: string
  /** The step that wrote the value, e.g. `Offer.extract`. */
  step?: string
  /** That step's version. */
  version?: string
}

/** A provider that records per-field provenance. */
export interface ProvenanceStore {
  /** Record where `field` of a record came from (replaces any earlier entry). */
  setProvenance(type: string, id: string, field: string, provenance: Provenance): Promise<void>
  /** Provenance for every field of a record that has it, keyed by field. */
  getProvenance(type: string, id: string): Promise<Record<string, Provenance>>
}

/** Whether a provider records provenance. */
export function hasProvenance(provider: unknown): provider is ProvenanceStore {
  const p = provider as Partial<ProvenanceStore> | null
  return (
    typeof p === 'object' &&
    p !== null &&
    typeof p.setProvenance === 'function' &&
    typeof p.getProvenance === 'function'
  )
}

/** The provenance columns, in file order. */
export const PROVENANCE_FIELDS = ['sourceUrl', 'quote', 'date', 'step', 'version'] as const
