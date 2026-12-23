---
'ai-database': minor
---

**Breaking:** if you give a record in place of its id, as in `create({ owner: company })` for `owner: '->Person|Company'`, the reference has the type of that record, also in a list and in `update()`, `upsert()` and `db.set()`. Only the id was used, so a `Person` with the same id became the owner.

- A whole record also wins over `owner$matchedType`.
- The same goes for an object with `$id` and `$type`. `{ $id: 'c', $type: 'Person' }` stays a `Person` if there is no `Person` with this id, and gets no relation then. Before, it became the existing `Company` `c`.
- A reference of another record, such as `deal.owner`, keeps its type too, unless you name one in `owner$matchedType`. A copy, as in `{ ...job, owner: other.owner }`, names the old type. Use `await other.owner`, or set `owner$matchedType`.
