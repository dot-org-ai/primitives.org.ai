---
'ai-database': minor
---

**Behavior change:** records that a `create()` or a transaction makes along the way without an id, for example for `~>` or nested data, now get a UUID from `ai-database`, as the main record did. A provider of your own must store the id that it is given. One that accepts only its own ids, such as numbers, now fails for these records too.

If a `create()` or a transaction fails, the undo now also covers the write that failed. A provider can store a write and still report an error, for example on a timeout, or when an `NS` of an earlier version cannot remove a field. Such a write used to stay, and the error did not mention it.

- If the failed write stored nothing, nothing changes. What it stored on records that the `create()` made itself is taken back.
- On other records, and on a record with an id that you chose, the undo cannot tell the failed write from the same write by another caller. So it leaves it and names it after `Could not undo:`. `DurableProvider` cannot look up relations outside a snapshot, so a failed relation between existing records is always named there.
- A write that reaches the store only after the undo, for example after a timeout, stays and is not named.
