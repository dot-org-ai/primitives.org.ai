---
'ai-database': minor
---

`db.on('Post.created', handler)` works. It took any name, but called the handler only for `draft` and `resolve`. All other names now go to the events of the store, as with `events.on()`.

**Breaking:** `db.on()` and `events.on()` throw a `CapabilityNotSupportedError` if the store has no events, such as Postgres, ClickHouse and `DOSqliteAdapter`. The handler never ran there, without a message. If `provider` is a function, the store comes later, and this is an error in the log. A name that is not a pattern of events, such as `Post created`, throws a `ValidationError`.

A handler that you remove before the store is there no longer runs.
