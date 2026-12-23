---
'ai-database': minor
---

The relations of a record follow its ids. If `update()` or `upsert()` changes the ids of a `->` or `~>` field, `related()` of the provider finds the new records and not those from before, and `db.Edge` has the Edges of `~>` accordingly. They kept what `create()` had written. This holds for `DB()`, `db.set()`, `seed()` and `createEntityOperations()`. If a write fails, those before it are taken back, or the error names what could not be.

- Only what the update changes in the field counts. A relation from `relate()` stays, unless the field had its target before and does not now.
- An id without a record gets no relation, and gets none later either, when the record is created. Leave the id out and give it once more, or call `relate()`.
- `DB()` still writes no relation for a single `->`, because that would cost each creation at least two more calls to the store. One that exists follows. `createEntityOperations()` writes it, but no longer for an id without a record, which some stores refuse.
- An update that gives such a field reads the record first, and the relations if the ids change. Other updates cost nothing more.
- What an update by an earlier version left behind stays, because the record no longer has those ids. Call `unrelate()` of the provider for it.
- Two updates of one record at the same time can both start from the same ids. The record has those of the later one, but the relation of the other can stay as well. Reads through the schema use the ids, so they are right.
