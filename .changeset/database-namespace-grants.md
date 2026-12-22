---
'ai-database': minor
---

**Breaking:** callers can no longer choose the namespace of `DatabaseService`.
`open(namespace)` served any name a caller passed, so everyone who held the service
binding could read and change every namespace. It now serves only the namespace in
the new `DATABASE_NAMESPACE` variable and refuses any other name.

**Action required.**

- Set `DATABASE_NAMESPACE` to the name your callers pass, or `default` if they pass
  none. Until then `open()` fails with "No valid namespace is configured".
- If callers use several namespaces, authenticate each caller in your own
  `WorkerEntrypoint` and return `new DatabaseServiceCore({ namespace, authorize })`.
  The `authorize` check runs before every operation and every event delivery.
- Return a new `DatabaseServiceCore` to each caller. Releasing one ends the subscriptions made
  through it, so a caller that releases a shared one ends those of everyone.
- Replace `new DatabaseServiceCore('name')` with
  `new DatabaseServiceCore({ namespace: 'name' })`. The namespace is now required,
  and must be 1-64 letters, digits, hyphens or underscores.
- On a direct instance, await `on()`, `clear()`, `setEmbeddingsConfig()`,
  `setUseAiFunctions()` and `setEmbeddingProvider()`. They now return promises, as
  they always did over RPC.
- In the exported `DatabaseWorkerService` interface, `on()`, `unsubscribe()`, `clear()`
  and `setEmbeddingsConfig()` may now return promises. Await them if you call the
  interface directly.

`createWorkerProvider()` takes an `onError(error, method)` option. It reports a refused
or failed `on()`, unsubscribe or `setEmbeddingsConfig()`, which return no promise. The
default is `console.error`. `on()` now throws for an invalid pattern, and a failing
event handler now fails the `emit()` that called it, as with the in-memory provider. A
subscriber whose `authorize` check takes longer than 5 seconds misses that event.

This service keeps its data in memory, so there is nothing to migrate. `DatabaseDO`
and the names of its objects are not affected.

A handler passed to `on()` over RPC now receives the events caused by calls on the same
service object, not those of another one that the same request opened. Before,
Workers RPC released it when `on()` returned, and every matching `emit()` then failed.
Delivery to other callers is not supported, unless a Durable Object hosts
`DatabaseServiceCore`. That object does not hibernate while a handler is subscribed. Other
clients can write while a handler is subscribed, and when its client disconnects, also in
the middle of a call. The subscription ends when its service is released, when the
connection is lost, or when the handler takes longer than 10 seconds. An event waits at
most those 10 seconds for all such handlers together.

The `concurrency` option of the in-memory provider now limits the handlers of each event
on their own, not those of all events together. A request that ended while its handler ran
kept its slot, so that after 10 of them no write with a matching handler finished.
