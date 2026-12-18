# Changelog

## 1.2.0

### Minor Changes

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

### Patch Changes

- f2f48bf: Define applicable obligations, interchangeable agents and exact books. Run scoped orders from a SQLite journal with independent receipts, role handoffs, frozen terms, reconciliation and autonomy measures. Connect the workflow database provider, reject unsafe integer evidence and keep previous digests out of new journal entries.

## [1.0.0] - 2026-01-15

### Added

- Core model: Nouns, Verbs, Things, Actions
- MemoryProvider for in-memory storage
- NS Durable Object with SQLite persistence
- NSClient HTTP client
- R2 persistence (snapshots, WAL, JSONL)
- ai-database adapter (DBProvider interface)
- Schema validation with opt-in validation
- Batch operations (createMany, updateMany, deleteMany, performMany)
- Graph traversal (related, edges)
- Linguistic derivation (pluralization, verb conjugation)
- Query limits (DEFAULT_LIMIT=100, MAX_LIMIT=1000)
- Custom error classes (NotFoundError, ValidationError, ConflictError)

### Security

- SQL injection prevention with orderBy validation
- GDPR compliance with deleteAction support

### Documentation

- Comprehensive MDX documentation in content/digital-objects/
- README with quick start and examples
