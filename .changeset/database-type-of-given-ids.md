---
'ai-database': minor
---

**Behavior change:** if you pass the id of an existing record to a `~>` field with a union, such as `~>Skill|Tool`, `create()` now looks up which of the types has it. The record, its relation and its Edge then name that type. Until now they named the first type, or none.

- If several types have the id, the first in the union counts. To choose another, pass it as `<field>$matchedType`, or as `<field>$matchedTypes` for a list.
- If none has it, the type stays open in the record, and a read looks for it. The relation and the Edge name the first type.
- This costs up to one `get()` per type for each id. A field with one type costs nothing more.
- `update()`, `upsert()`, `set()` and `seed()` now do the same if you change such a field, with `->` as well as `~>`. Until now the types of the ids before stayed in the record, so that a read of the new ids gave `null` or left them out. An id that was there before keeps its type if a record has both. This costs one more `get()` for the record in `update()`, and only if you give such a field.
- A type that you pass to `update()` counts, unless it is the stored one and the id is another, as in a changed copy: `{ ...job, main: 'saw' }`. Then that type is the first to be looked in, and stays if no type has the id. It is the same for each id of a list.
- A list from `resolve()` now has `<field>$matchedTypes` for a union, in place of a `<field>$matchedType` that only fitted its last match. Pass it on to `create()`. A record that one hint created and a later one found is no longer in the list twice.

Relations that were stored with the wrong type are still found and removed. They are not corrected, so with ClickHouse such a relation can still change its target when a record of the first type gets the same id. To correct one, call `unrelate()` and `relate()` with the right type.

If an earlier `update()` left the wrong types in a record, a list with another number of types than ids now reads correctly. For a single field, or a list of the same length, give the ids to `update()` once more. A read cannot tell such a type from one that you named on purpose.

The Edge of a `~>` relation between long ids gets a hash as its id if it would be longer than 512 characters. The types of a long list are looked up 20 ids at a time.
