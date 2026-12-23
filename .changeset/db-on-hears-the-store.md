---
'ai-database': minor
---

`db.on('Post.created', handler)` works. It took any name, but called the handler only for `draft` and `resolve`. All other names now go to the events of the store, as with `events.on()`.

**Breaking:** such handlers of `db.on()` in your code never ran, and now they do. With the memory store, a write waits for them, and fails if one throws.

**Breaking:** `db.on()` and `events.on()` throw a `CapabilityNotSupportedError` if the store has no events, such as Postgres, ClickHouse and `DOSqliteAdapter`. The handler never ran there, without a message. If `provider` is a function, the store comes later, and this is an error in the log. A name that is not a pattern of events, such as `Post created` or `create`, throws a `ValidationError`. Before, the documentation of `db.on()` named `create`, `update` and `delete`: use `*.created`, `*.updated` and `*.deleted`.

A handler that you remove before the store is there no longer runs. Names of types and events can have digits, such as `Post2.created`. `setProvider()` warns if handlers were added before it, because they hear the default store.
