---
"digital-objects": patch
---

Make batch operations work on real Durable Objects. `createMany`, `updateMany`,
`deleteMany` and `performMany` on `NS`, and the `/batch/*` routes, always failed
there because Workers refuse SQL `BEGIN TRANSACTION`. They now run in
`storage.transactionSync()`, so a batch is stored in full or not at all.
