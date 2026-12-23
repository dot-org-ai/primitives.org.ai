---
'ai-database': minor
---

Types of `DB()`:

- `create()` and `upsert()` ask only for required fields with a type, such as `'string'`. Optional fields, relations and described fields can be left out. Without `as const` on the schema, TypeScript does not know which are required, so it asks for none.
- A reference takes an id or a record, also in `update()`. With `as const` it took only a record. An optional field takes `null`.
- `create()` returns the record, so `$id` is a `string`. It returns a draft only with `draftOnly: true`. The `$errors` of a cascade and the hints for a search, such as `topicHint`, have types too.
- `db.Noun`, `db.Verb` and `db.Edge` have types. They can only be read: `create()` on them always threw, and is now a type error for `DB<DatabaseSchema>()` too.

`db.Noun.get()` and `db.Edge.get()` return `$id` and `$type`, as `list()` does.

**Breaking** for TypeScript only: the handler of `db.on('Post.created', …)` gets a `DBEvent` and no longer `unknown`, so a cast to another type can need `as unknown as`. The records of `db.Noun`, `db.Verb` and `db.Edge` have only the fields of their types. A cast of what `create()` returns to a `Draft` needs `draftOnly: true` in the call.
