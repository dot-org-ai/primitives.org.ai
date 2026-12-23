---
'ai-database': minor
---

These options now work. They were accepted and had no effect:

- `orderBy` and `order` of `list()` and `forEach()` for `Noun`, `Verb` and `Edge`, `limit` and `offset` for `Edge`, and `offset` without `limit` for all three. `limit: 0` gives an empty list, as for other types.
- `enabled: false` in the `embeddings` of the memory provider. It is now the same as `false` for the type.

**Breaking:** two calls throw instead of ignoring an option. `forEach()` of a list, such as `db.Lead.list().forEach()`, takes no `where`: it called your function for every entity. Use `db.Lead.list({ where })` or `db.Lead.forEach({ where }, …)`. `analyticsQuery()` of ClickHouse takes no parameters: put them in the SQL. The types no longer have options which did nothing: `fields` of `SemanticSearchOptions` in `semantic.ts`, `dbSystem` and `dbName` of `withDatabaseTelemetry()`, and `rowCount` of `recordDBQuery()`.
