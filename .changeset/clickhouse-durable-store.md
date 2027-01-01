---
'ai-database': minor
---

`ClickHouseDurableProvider` works as the `provider` of a `DurablePromise`, also through `withContext()`. It failed with a `TypeError`, and nothing was saved. `createPromise()` now saves too: it returned a promise without a store. The provider has the new methods `cancelAction()` and `retryAction()`, and it sets `startedAt` and `completedAt` when the status changes.

**Breaking for TypeScript:** the type of `provider` is now `DurableActionStore`, which says what a store of your own needs. `MemoryProvider` has it. `getCurrentContext()?.provider` has this type too, so to call other methods of a `MemoryProvider` on it, keep your own reference.
