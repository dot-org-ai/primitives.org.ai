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
- **Behavior change:** `create()` rejects an id that exists on Postgres and ClickHouse, with
  `EntityAlreadyExistsError`, as the other providers do. Postgres kept the old record and returned
  the new data as if it were stored. ClickHouse replaced the record. Use `upsert()` to write either
  way. ClickHouse cannot claim an id safely: when several instances create one id at the same
  moment, all of them can be rejected while one record stays, or one can succeed and its record
  can still be lost. Postgres ids are unique across types. A custom `PgExecutor` must return the rows of
  `INSERT ... RETURNING`. `commitBatch()` still accepts ids that exist.
- A failed `create()` or cascade no longer deletes a record that was there before, or its relations.
  It removes only records it can prove it created, and the error names any that it leaves. Providers
  can implement `undoCreate()` to give that proof. Without it, as with `RDBProviderAdapter`, records
  with an id the caller chose are left. The Durable Object has a new route for it, so deploy it
  before its clients. Undo of a create also removes what others have changed in that record since.
- ClickHouse and Postgres creation times have six random digits after the milliseconds.
- `related()` and `vectorSearch()` work on ClickHouse. The query had a syntax error.
- `POST /events/rebuild` leaves out fields that an update removed. It does not enforce the stored
  schema, because the history may be older, and lists violations in `schemaErrors`.
- A failed `create()` or cascade restores the records it had updated without leaving null fields.
- The memory provider applies `limit` and `offset` of a search to the matches.
