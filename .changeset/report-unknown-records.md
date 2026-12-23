---
'digital-objects': minor
---

Hosts change nothing: no bindings, migrations or variables.

**A restore says what it skipped.** `importJSONL()`, `importFromR2()` and `restoreSnapshot()` skip
records of a type that this version does not know, such as those of a newer version. Until now they
did not say so. The result now has `skipped`, for example `{ later: 2 }`. It is absent if nothing was
skipped.

With the new option `strict: true`, they refuse such a backup before they write anything, and name the
line or the snapshot. `importJSONL()` then also refuses a line that is not valid before it writes
anything. For a stream it holds all lines in memory.

`restoreSnapshot()` now returns the numbers of nouns, verbs, things and actions, as `importJSONL()`
does. `replayWAL()` still stops at an entry of an unknown type.
