---
'ai-database': minor
---

These options now work. They were accepted and had no effect:

- `orderBy` and `order` of `list()` for `Noun`, `Verb` and `Edge`, `limit` and `offset` for `Edge`, and `offset` without `limit` for all three. `limit: 0` gives an empty list, and a `limit` or `offset` that is negative or not a whole number throws, as for other types.
- `where`, `orderBy`, `order`, `limit`, `offset` and `fields` of `search()` for `Noun`, `Verb` and `Edge`, and `suppressErrors` and `onError` for `Edge`. `minScore` throws there, except 0, because these searches give no scores.
- `orderBy`, `order`, `limit` and `offset` of `forEach()` of every type, such as `db.Lead.forEach(callback, { limit: 10 })`.
- `enabled: false` in the `embeddings` of the memory provider. It is now the same as `false` for the type.

**Breaking:** these calls throw instead of ignoring an option:

- `search()` for `Noun`, `Verb` and `Edge`, for a `minScore` other than 0, for a `limit` that is negative or not a whole number, and for an `orderBy` that is empty or not a valid name.
- `forEach()` of a list, such as `db.Lead.list().forEach()`, takes no `where`, `orderBy`, `order`, `limit` or `offset`: it called your function for every entity. Use `db.Lead.list({ where })` or `db.Lead.forEach({ where }, …)`.
- `analyticsQuery()` of ClickHouse with parameters: put them in the SQL.

The types no longer have options which did nothing: `fields` of `SemanticSearchOptions` in `semantic.ts`, `dbSystem` and `dbName` of `withDatabaseTelemetry()`, and `rowCount` of `recordDBQuery()`.
