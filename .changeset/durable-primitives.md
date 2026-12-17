---
"digital-objects": minor
"ai-database": minor
"ai-primitives": minor
"@graphdl/core": minor
---

Add an opt-in SQLite Durable Object owner, replayable journal delivery and scoped database provider. Expose versioned operation assembly and GraphDL behavior declarations. Existing applications keep their current storage defaults.

Expose verified CDC reads for canonical raw and Pipelines journal files. Preserve the v1 writer and reject unsupported schemas before advancing delivery.

Share reads across concurrent database projections and resolve nested relations by
type and ID. Reject incomplete behavior plans before starting a simulation.
SQLite upgrades now check imported orders against the same print floor as replay.
Re-linking a previously claimed order preserves the last issued print.
Validate projection results before pinning the first successful snapshot.

Database iteration now saves resumable checkpoints in the action result.
Persisted items require stable, unique IDs. A failed notification or checkpoint
stops iteration without repeating a successful item.
