---
'ai-database': minor
---

A `DurablePromise` with a store does its work again. With `createMemoryProvider()` as `provider` it always failed with "Entity not found" before the work began, because the store kept the action under a different ID than `actionId`. Now `getAction(promise.actionId)`, `dependsOn`, `cancel()` and `retry()` find it. A store of your own gets this ID as the second argument of `createAction()`. If it gives another ID, the work is done too, but `actionId` does not find the action.

Work that you cancel before it begins does not begin, and an action that you cancel stays `cancelled` when its work ends later. If the store gives its own ID, you can also cancel before it has answered. `retry()` of a cancelled promise with a store says that it was cancelled.

Calls of `cancel()` that overlap share one cancel. The second one failed, and then the work ran although the promise was cancelled. If the store cannot record a cancel, each such call throws and the work runs once. Calls of `retry()` that overlap share one retry.
