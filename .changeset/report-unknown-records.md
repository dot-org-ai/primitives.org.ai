---
'digital-objects': minor
---

Hosts change nothing: no bindings, migrations or variables.

**A restore says what it skipped.** `importJSONL()`, `importFromR2()` and `restoreSnapshot()` skip
records of a type that this version does not know, such as those of a newer version. Until now they
did not say so. The result now has `skipped`, for example `{ later: 2 }`. It is absent if nothing was
skipped.

With the new option `strict: true`, they refuse such a backup before they write anything, and name the
line or the snapshot. They then also check first that each record has the fields that it needs, such as
the noun of a thing. `importJSONL()` checks that each line is valid, and `restoreSnapshot()` that no
newer version made the snapshot. An import of a stream holds its lines in memory, and stops reading at
the first bad one. The provider can still refuse a record later, for example because it is too large.
Then the records before it stay.

An unknown field of a snapshot counts its records if it is a list, and one if it is an object. A name
of more than 200 characters is cut. A snapshot without one of its four lists is now always refused
before anything is written. Until now the restore stopped halfway.

`restoreSnapshot()` now returns the numbers of nouns, verbs, things and actions, as `importJSONL()`
does. `replayWAL()` still stops at an entry of an unknown type.
