---
'ai-database': minor
---

`MemoryProvider` and `ClickHouseProvider` can hold two records with the same id, of two types. Their relations no longer get mixed up:

- `create()` with an id of your own left out a relation if the same relation to a record of another type with that id existed. It now writes it.
- With ClickHouse, `related()` returned the records of every type with the id, and also what a record of another type with the same id as the first was related to. `unrelate()` removed all of those relations. Both now go by type.

If a relation names a type that has no record with the id, as can happen with a union such as `~>Skill|Tool`, the record of the other type still counts. In a provider of your own that can hold such records, implement `hasRelation()`. No stored data has to be changed.
