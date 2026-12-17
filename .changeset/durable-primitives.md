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
