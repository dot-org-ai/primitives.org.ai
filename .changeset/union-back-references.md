---
'ai-database': minor
'@graphdl/core': minor
---

A union can have a back reference: with `owner: '->Person|Company.deals'`, both `Person` and `Company` have `deals`. It works with `->`, `~>`, `<-` and lists. Before, `await deal.owner` gave the id only, no type had `deals`, and a record that needed a generated owner could not be created. `->Person|Person.deals` keeps its back reference too.

- `db.Edge` has a record for each type and for each `deals`.
- **Breaking** for TypeScript: the inferred type of `owner` is `Person | Company`, and for `->Author.posts` it is `Author`. It was `string`, although the value is a record. Code that reads such a field as a text, or `find({ author: 'id' })`, no longer compiles. An id still works in `create()` and `update()`.
- `getReferencingEntities()` of `@graphdl/core` finds a reference by every type of a union.
- **Breaking:** `Graph()` refuses a back reference that is not after the last type, as in `->Person.deals|Company`, which gave a back reference with the name `deals|Company`. `DB()` refused it before, and now says which form works.
