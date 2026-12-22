---
'ai-database': minor
---

Every provider now says when a record was created and changed, so natural language queries with a time range work on all of them.

**Behavior change:**

- `create()` and `update()` of `createDurableProvider` and `createDigitalObjectsProvider` store `createdAt` and `updatedAt` in the record, as the other providers do. They replace fields of those names that `create()` gets, and `update()` keeps `createdAt`. If you keep your own dates there, store them under another name. `mutate()` of the durable provider still writes exactly what it gets.
- `commitBatch()` of the PostgreSQL and ClickHouse providers adds both fields to records that do not have them.
- A natural language query with a time range rejects if any record it would check has no `createdAt`. It left such records out. The error names up to five of them. To repair a record that has none, pass it to `update()`: `update(type, id, { createdAt })`. `update()` still ignores it for a record that has one.
