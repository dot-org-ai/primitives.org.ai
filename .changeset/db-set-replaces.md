---
'ai-database': minor
---

**Breaking:** `db.set()` replaces the record, as its documentation says. It kept the fields that you left out. `$id`, `$type`, `createdAt` and `updatedAt` stay. A store that cannot remove a field gets `null` for it. To keep the other fields, use `db.Lead.update()` or `db.Lead.upsert()`.
