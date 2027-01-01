---
'digital-objects': minor
---

**Breaking:** `DO()` of `digital-objects` waits for each async migration before it starts the next one and records its version. It recorded the version at once, so a migration that failed later counted as done and never ran again. If that happened to you, run the migration again yourself.

- `bind()` still returns at once. With an async migration, wait for the new `ready()` before you use the object. It rejects if a migration fails. Without an async migration, nothing else changes: they are done when `bind()` returns, and it throws if one fails.
- The first migration that fails stops the others. The version of each finished one is recorded, also if none is async, so the next start goes on with the one that failed, and does not repeat those before it.
- A second start with the same `DOStorage` object waits for the migrations of the first, and does not run them again. If they fail, it fails too. With two adapters for one `ctx.storage`, each runs the migrations, so make one adapter for each instance of the Durable Object.
- A migration does not run in a transaction. If it fails or the object crashes, what it wrote until then can stay, and the next start runs it again from its beginning. Write migrations so that this is safe.
- There is no time limit. While a migration does not end, `ready()` waits and no version is recorded.
