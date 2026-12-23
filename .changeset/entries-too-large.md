---
'digital-objects': minor
'ai-workflows': minor
'digital-tasks': minor
'human-in-the-loop': minor
'autonomous-agents': minor
'digital-workers': minor
---

Hosts change nothing: no bindings, migrations or variables. A host that does not update keeps the
error texts of the storage.

**Breaking: errors about size have new texts.** Code that looks for `SQLITE_TOOBIG` in them has to look
for the texts below.

**An error now names what has become too large to store.** A Durable Object stores at most 8 MB in one
entry, or 128 KiB if its class has no SQLite storage. Beyond that a change failed with `string or
blob too big: SQLITE_TOOBIG`, without a hint of what was too large. As before, nothing is stored, and
the object goes on with its other work.

- Tasks, reviews, agents, workflows, their history and delayed events, and state machines say
  `The stored entry "task:abc" would be too large, so nothing was changed`. A task queue, which is one
  entry, says `"queue"`.
- A `DurableOwner` throws `version_too_large`. Deleting a record stores all its links in one version,
  so a record with very many links cannot be deleted at once. Remove some of the links first.

`digital-objects/scope` exports `putEntries()`, which writes entries within a transaction and throws
this error, and `isTooLarge()` and `tooLarge()` for storage of your own.
