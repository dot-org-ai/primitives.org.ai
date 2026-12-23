---
'ai-database': minor
---

**Breaking:** `create()` writes no relation and no Edge for an id that has no record, as `update()` does. The id stays in the record, so `await post.tags` finds the record once it exists. This is the same for lists and for `~>`, with every provider.

- `DatabaseDO` refused such a relation, and the whole `create()` was undone. Now the record is stored.
- The other providers wrote the relation, which `related()` gave once the record existed. If you need that, create the other record first, or call `relate()` of the provider afterwards.
- This costs one `get()` for each id that you give in a list of `->` or in a `~>` field. For a union, one of those that look for the type is enough.
