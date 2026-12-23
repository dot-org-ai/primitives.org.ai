---
'ai-database': minor
---

A `DurablePromise` with a store does its work again. With `createMemoryProvider()` as `provider` it always failed with "Entity not found" before the work began, because the store kept the action under a different ID than `actionId`. Now `getAction(promise.actionId)`, `dependsOn`, `cancel()` and `retry()` find it.

Work that you cancel before it begins does not begin, and an action that you cancel stays `cancelled` when its work ends later.
