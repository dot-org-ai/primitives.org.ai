---
'ai-database': minor
---

**Behavior change:** the migration steps `removeField` and `renameField` remove the old field from the records. They set it to `null`. So do `changeType` and `transformData` for a field whose new value is `undefined`.

- The field is gone with `MemoryProvider`, and with the PostgreSQL, ClickHouse, Durable Object and Worker providers. With `createDigitalObjectsProvider()` it is `undefined`.
- It becomes `null`, as before, with a provider that ignores `undefined`. One is `createDBProviderAdapter()` over an `NSClient`, which sends JSON.
- If the value stays even then, the migration reports an error and the version does not move on.

Each changed record is read once more to check. Records that an earlier migration set to `null` keep it. A `renameField` that runs again after a failure keeps the values that it had moved.

`get()` of `createWorkerProvider()` returns `$type`, as `list()` and every other provider do.
