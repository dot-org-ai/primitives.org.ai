---
'ai-database': minor
---

`MemoryProvider` and `ClickHouseProvider` can hold two records with the same id, of two types. Their relations no longer get mixed up:

- `create()` with an id of your own left out a relation if the same relation to a record of another type with that id existed. It now writes it.
- With ClickHouse, `related()` returned the records of every type with the id, and also what a record of another type with the same id as the first was related to. `unrelate()` removed all of those relations. Both now go by type.
- With ClickHouse, `delete()` also removed the relations of a record of another type with the same id. It now removes only those that name the type of the deleted record. An action from `recordAction()` that names the id without a type stays until the last record with that id is deleted.
- With ClickHouse, `vectorSearch()` also scored a record by the vector of another type with the same id, and could return it twice. If you insert into `embeddings` yourself, `type` must be the type of the record. Rows with another type, or an empty one, were found until now and no longer are.

If a relation names a type that has no record with the id, as can happen with a union such as `~>Skill|Tool`, the record of the other type still counts, unless both types have the id. With ClickHouse, a relation that names such a type stays when you delete the record that it means while a third type has the id, and then leads to that one. In a provider of your own that can hold such records, implement `hasRelation()`. No stored data has to be changed.
