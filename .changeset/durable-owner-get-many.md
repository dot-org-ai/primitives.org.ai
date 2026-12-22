---
"digital-objects": minor
---

Add `getMany(route, keys)` to the SQLite Durable Object owner. Owners that enable `maxBatchSize` can read several records under one read grant at a single owner head. Requests stay within `maxBatchSize`, at most 64 keys, and 1 MiB of UTF-8 JSON.
