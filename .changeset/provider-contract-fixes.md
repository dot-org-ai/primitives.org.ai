---
"ai-database": minor
---

`RDBProviderAdapter` now works over a real RDB, and the providers agree on what an update does.

- `RDBProviderAdapter.search()` finds records. It always came back empty on SQLite, because the
  adapter relied on a filter SQLite cannot run and dropped the error. Errors from RDB now reject.
- `RDBProviderAdapter` records carry `createdAt` and `updatedAt`. `list()` sorts by any field and,
  like `search()` and `related()`, no longer stops at 100 rows. `list()` without `orderBy` is
  ordered by id.
- **Behavior change:** natural language queries apply the time range the model asks for, to the time
  a record was created. They reject if the model returns an unreadable date, or if the provider
  does not store `createdAt`.
- **Behavior change:** `update()` removes a field set to `undefined`, in every provider here. Use `null`
  to keep the field empty. For the Durable Object, `PATCH /data/:id` accepts the names in `remove`.
  Deploy the Durable Object before the clients that use it.
- **Behavior change:** `update()` ignores a supplied `createdAt`, as `create()` already did.
- A failed `create()` or cascade restores the records it had updated without leaving null fields.
- The memory provider applies `limit` and `offset` of a search to the matches.
