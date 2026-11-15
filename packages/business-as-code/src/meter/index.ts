/**
 * business-as-code/meter — the Meter lens.
 *
 * The load-bearing metering-derivation primitive: reads over the events.do
 * append-only 5W+H ledger, binds ONE `finance/Pricing` to a `derive` map of
 * commutative-monoid folds, and compiles to an AggregatingMergeTree MV chain so
 * batch ≡ streaming ≡ MV is one provable computation. Two structural misuse
 * guards — construction-time coverage (drift is unrepresentable) and a
 * monoid-only safe path (no arbitrary reducer) — replace documentation.
 *
 * Design: vault/spikes/2026-07-21/meter-lens-INTERFACE.md (stack-q9g.8.1).
 * Importable via the `business-as-code/meter` subpath export.
 *
 * @packageDocumentation
 */

// The fold algebra
export type { Reducer, StateOf, FieldPath } from './reduce.js'
export { Reduce, field } from './reduce.js'

// The basis
export type { Basis, Subject } from './basis.js'
export { basis, basisIdentity, subjectOf, subjectColumn, basisDescriptor } from './basis.js'

// The meter binding — `Meter` is a merged interface+function; one re-export
// carries both meanings.
export type { MeterDef, Settlement, Window, FlushPolicy, UsageResult } from './meter.js'
export { Meter, requiredBasisNames, windowRange } from './meter.js'

// The ClickHouse compile
export { compilePlan, compileBasis } from './compile.js'

// Shared / events.do mirror types (TODO: re-home on events.do package)
export type {
  Event,
  EventQuery,
  EventSource,
  Ref,
  ResolvedWho,
  ChAggregate,
  ChSource,
  ChMeterPlan,
  ChBasisRollup,
} from './types.js'
