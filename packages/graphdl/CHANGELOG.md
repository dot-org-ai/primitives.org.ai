# @graphdl/core

## 0.5.0

### Minor Changes

- 01782a8: Add `bindScalarTypes(graph, types)` to resolve named scalars to their primitive
  storage types without adding relationship edges. The original `Graph(input)`
  behavior and explicitly declared relationships are unchanged.
- 55fa1ae: Add an opt-in SQLite Durable Object owner, replayable journal delivery and scoped database provider. Expose versioned operation assembly and GraphDL behavior declarations. Existing applications keep their current storage defaults.

  Expose verified CDC reads for canonical raw and Pipelines journal files. Preserve the v1 writer and reject unsupported schemas before advancing delivery.

  Share reads across concurrent database projections and resolve nested relations by
  type and ID. Reject incomplete behavior plans before starting a simulation.
  SQLite upgrades now check imported orders against the same print floor as replay.
  Re-linking a previously claimed order preserves the last issued print.
  Validate projection results before pinning the first successful snapshot.

  Database iteration now saves resumable checkpoints in the action result.
  Persisted items require stable, unique IDs. A failed notification or checkpoint
  stops iteration without repeating a successful item.

- 98d60ca: Add an opt-in `Graph(input, { profile: 'noun@1' })` reader for required-only fields, indexed unique fields, inline enum values and explicit reference objects. Existing `Graph(input)` calls retain the original modifier semantics.

## 0.4.0

### Minor Changes

- aff0c81: Fold content-derived-id primitive into @graphdl/core (consolidate accidentally-scoped @primitives/content-derived-id).

  The canonical sha256-prefix-12 content-derived ID generator (`{type}_{12hex}` format with key-sorted JSON canonicalization, plus the FNV-1a → sha256 migration helper) now lives inside `@graphdl/core` under `src/ids/`.

  Two ways to import:

  - Subpath: `import { deriveContentId, canonicalize } from '@graphdl/core/ids'`
  - Root: `import { deriveContentId, canonicalize } from '@graphdl/core'` (re-exported for convenience)

  The standalone `@primitives/content-derived-id` package is removed — it was accidentally scoped under `@primitives/`, an npm scope we do not own, and is content-addressing machinery that belongs alongside graphdl's noun/verb/relationship primitives.
