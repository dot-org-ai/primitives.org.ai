---
'digital-objects': minor
'ai-database': minor
---

**Breaking:** `related(type, id, relation)` of `createDBProviderAdapter()` works as on every other provider of ai-database: `type` is the type of the record with this `id`, and the result has every record that it has the relation to, of any type. It took `type` as the type of the results and also followed a relation backwards, so a relation list of a `DB()` on `createDigitalObjectsProvider()` was empty unless both types were the same. Pass the type of the source, and filter by `$type` if you need one type only.

`unrelate()` of the memory provider of ai-database also deletes a relation if you name the wrong type of a union, as the other providers do. `hasRelation()` already found such a relation.
