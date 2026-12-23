---
'ai-database': minor
---

**Breaking:** `create()` of `DB()` throws if you give an empty text as the id of a single `->` field, as it does for `~>`, for a union and in a list. It stored the text, and reading the field gave nothing. Leave the field out instead. `update()`, `upsert()`, `db.set()` and `seed()` refuse an empty id in the same way, also in a list, unless the record has one already. To empty a field, pass `null`.

**Breaking:** `list()` of `Noun`, `Verb` and `Edge` throws for an `orderBy` that cannot be the name of a field, such as an empty text, as it does for your own types. It ignored an empty one.
