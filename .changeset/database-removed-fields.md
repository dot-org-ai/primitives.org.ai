---
'ai-database': minor
---

**Behavior change:** the migration steps `removeField` and `renameField` remove the old field from the records. They set it to `null`. So do `changeType` and `transformData` for a field whose new value is `undefined`.

- The field is gone with `MemoryProvider`, with the PostgreSQL, ClickHouse, Durable Object and Worker providers, and with `createDBProviderAdapter()` over an `NSClient`. With `createDigitalObjectsProvider()` it is `undefined`.
- It becomes `null`, as before, with a provider that ignores `undefined`, such as one that sends JSON.
- Over an `NS` of an earlier version the migration stops with an error. Update the NS Worker and run it again.
- If the value stays even then, the migration reports an error and the version does not move on.

If a `create()` fails and is undone over such an `NS`, a field that it added to an existing record becomes `null`, and the error says that the record could not be restored.

Each changed record is read once more to check. Records that an earlier migration set to `null` keep it. A `renameField` that runs again after a failure keeps the values that it had moved.

`get()` of `createWorkerProvider()` returns `$type`, as `list()` and every other provider do.
