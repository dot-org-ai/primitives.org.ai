---
'ai-database': minor
---

If you give a record in place of its id, as in `create({ owner: company })` for `owner: '->Person|Company'`, the reference has the type of that record, also in a list and in `update()`, `upsert()` and `db.set()`. Only the id was used, so a `Person` with the same id became the owner. The same goes for an object with `$id` and `$type`, and for a reference of another record, such as `deal.owner`, unless you name the type in `owner$matchedType`.
