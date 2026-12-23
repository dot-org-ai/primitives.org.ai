---
'ai-database': minor
---

`create()` of `createEntityOperations()` treats the ids that you give it for a `->` or `~>` field like those that it finds or makes itself. It writes the relation, for `~>` also the `Edge`, and for a union it stores the type of each id. It stored only the ids, so `related()` did not find them, and a read had to look in each type of the union.

**Breaking:** it throws if such an id is an empty text, or if a list of ids has an item that is not a text, as `DB()` does. It stored them. Leave the field out instead.
