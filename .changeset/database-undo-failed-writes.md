---
'ai-database': minor
---

If a `create()` or a transaction fails, the undo now also covers the write that failed. A provider can store a write and still report an error, for example on a timeout, or when an `NS` of an earlier version cannot remove a field. Such a write used to stay, and the error did not mention it.

- What the failed write stored is taken back. If it stored nothing, nothing changes.
- If the undo cannot tell who wrote a value, a relation, or a record with an id that you chose, it leaves it and names it after `Could not undo:`. `DurableProvider` cannot look up relations outside a snapshot, so a failed relation between existing records is always named there.
- Records that a `create()` or a transaction makes along the way without an id now get a UUID from `ai-database`, as the main record did. A provider of your own no longer chooses their ids.
