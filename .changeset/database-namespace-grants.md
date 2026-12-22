---
"ai-database": minor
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
- Replace `new DatabaseServiceCore('name')` with
  `new DatabaseServiceCore({ namespace: 'name' })`. The namespace is now required,
  and must be 1-64 letters, digits, hyphens or underscores.
- On a direct instance, await `on()`, `clear()`, `setEmbeddingsConfig()`,
  `setUseAiFunctions()` and `setEmbeddingProvider()`. They now return promises, as
  they always did over RPC.

This service keeps its data in memory, so there is nothing to migrate. `DatabaseDO`
and the names of its objects are not affected.
