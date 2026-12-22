---
"ai-workflows": patch
"digital-objects": minor
---

- Workflows: storing an artifact under a key that exists replaces it on every database provider,
  also when several callers store the key for the first time at once. Providers that reject duplicate
  ids made it fail.
- Digital objects: **behavior change:** `create()` rejects an id that exists, in the memory provider
  and in the ai-database adapter, as `NS` already did. They replaced the thing. Use `update()` to
  change a thing, or `delete()` it first. Ids are unique across nouns, so `create('Page', data, id)`
  also fails when a `Post` has that id.
- Digital objects: restoring a snapshot, replaying a write-ahead log and importing JSONL replace
  things that exist on every provider. They failed on `NS`.
- Digital objects: a thing that is deleted and created again in the same millisecond gets a later
  `createdAt`, so that undo in `ai-database` cannot mistake one for the other.
